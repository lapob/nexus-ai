/**
 * @module infrastructure/windows/process-table
 * @description Programmi più pesanti, thread, handle, connessioni e risposta del router per la telemetria di Control.
 *
 * Una sola chiamata di sistema (la tabella dei processi che usa anche Gestione attività) invece di una query WMI per
 * processo: pochi millisecondi. Si leggono nomi e contatori, mai righe di comando, finestre o contenuti.
 */

// #region 01 — Tabella dei processi

const PROCESS_TYPE = String.raw`using System; using System.Collections; using System.Collections.Generic; using System.Diagnostics; using System.Runtime.InteropServices; using System.Text;
public static class NexusProcesses {
  [DllImport("ntdll.dll")] static extern int NtQuerySystemInformation(int type, IntPtr data, int size, out int needed);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(int access, bool inherit, int id);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr process, int flags, StringBuilder path, ref int length);
  class Past { public long Created, Cpu, Io; }
  class Program { public string Name; public int Id; public double Cpu, Gpu; public long Memory, Io; }
  static Dictionary<long, Past> past = new Dictionary<long, Past>();
  static readonly Dictionary<string, string> titles = new Dictionary<string, string>();
  static readonly Stopwatch clock = Stopwatch.StartNew();
  static long pastAt = -1; static int size = 1 << 20; static IntPtr buffer = Marshal.AllocHGlobal(1 << 20);
  public static int Count, Threads, Handles; public static long Compressed;

  // gpu: percentuale del motore più usato per ogni processo. Restituisce le classifiche, o null se Windows non risponde.
  public static Hashtable Read(Hashtable gpu) {
    int needed, status;
    while ((status = NtQuerySystemInformation(5, buffer, size, out needed)) == unchecked((int)0xC0000004) && size < 1 << 26) {
      size = Math.Max(size * 2, needed + 65536);
      buffer = Marshal.ReAllocHGlobal(buffer, (IntPtr)size);
    }
    if (status != 0 || IntPtr.Size != 8) return null;
    long now = clock.ElapsedTicks;
    double span = pastAt < 0 ? 0 : (now - pastAt) / (double)Stopwatch.Frequency;
    pastAt = now;
    var next = new Dictionary<long, Past>(); var programs = new Dictionary<string, Program>();
    Count = 0; Threads = 0; Handles = 0; Compressed = 0;
    for (long at = buffer.ToInt64(); ; ) {
      var entry = new IntPtr(at);
      long id = Marshal.ReadInt64(entry, 80);
      Threads += Marshal.ReadInt32(entry, 4); Handles += Marshal.ReadInt32(entry, 96);
      if (id != 0) {
        Count++;
        IntPtr text = Marshal.ReadIntPtr(entry, 64);
        string name = text == IntPtr.Zero ? "" : Marshal.PtrToStringUni(text, (ushort)Marshal.ReadInt16(entry, 56) / 2);
        if (name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) name = name.Substring(0, name.Length - 4);
        var current = new Past { Created = Marshal.ReadInt64(entry, 32), Cpu = Marshal.ReadInt64(entry, 40) + Marshal.ReadInt64(entry, 48), Io = Marshal.ReadInt64(entry, 232) + Marshal.ReadInt64(entry, 240) };
        next[id] = current;
        long memory = Marshal.ReadInt64(entry, 8);
        if (name == "MemCompression" || name == "Memory Compression") Compressed = memory;
        else if (name.Length > 0) {
          Program program;
          if (!programs.TryGetValue(name, out program)) programs[name] = program = new Program { Name = name, Id = (int)id };
          program.Memory += memory;
          Past before;
          // Stesso numero ma nato in un altro momento: è un processo nuovo.
          if (span > 0 && past.TryGetValue(id, out before) && before.Created == current.Created) {
            program.Cpu += Math.Max(0, current.Cpu - before.Cpu) / 100000.0 / span / Environment.ProcessorCount;
            program.Io += (long)(Math.Max(0, current.Io - before.Io) / span);
          }
          if (gpu != null && gpu.ContainsKey((int)id)) program.Gpu += Convert.ToDouble(gpu[(int)id]);
        }
      }
      int step = Marshal.ReadInt32(entry, 0);
      if (step == 0) break;
      at += step;
    }
    past = next;
    var list = new List<Program>(programs.Values);
    var result = new Hashtable();
    result["memory"] = Top(list, delegate(Program p) { return p.Memory; }, 1 << 20);
    if (span > 0) {
      result["cpu"] = Top(list, delegate(Program p) { return Math.Min(100, p.Cpu); }, 0.05);
      result["gpu"] = Top(list, delegate(Program p) { return Math.Min(100, p.Gpu); }, 0.5);
      result["disk"] = Top(list, delegate(Program p) { return p.Io; }, 1024);
    }
    return result;
  }
  static object[] Top(List<Program> list, Converter<Program, double> value, double least) {
    list.Sort(delegate(Program a, Program b) { return value(b).CompareTo(value(a)); });
    var rows = new List<object>();
    for (int index = 0; index < list.Count && rows.Count < 5 && value(list[index]) >= least; index++) {
      var row = new Hashtable(); row["name"] = Title(list[index]); row["file"] = list[index].Name; row["value"] = Math.Round(value(list[index]), 1);
      rows.Add(row);
    }
    return rows.ToArray();
  }
  // Nome scritto dal produttore («Google Chrome» invece di «chrome»), letto una volta sola per programma.
  static string Title(Program program) {
    string title;
    if (titles.TryGetValue(program.Name, out title)) return title;
    title = program.Name;
    IntPtr process = OpenProcess(0x1000, false, program.Id);
    if (process != IntPtr.Zero) {
      try {
        var path = new StringBuilder(1024); int length = path.Capacity;
        if (QueryFullProcessImageName(process, 0, path, ref length)) {
          string described = FileVersionInfo.GetVersionInfo(path.ToString()).FileDescription;
          if (!string.IsNullOrWhiteSpace(described) && described.Trim().Length <= 40) title = described.Trim();
        }
      } catch { } finally { CloseHandle(process); }
    }
    return titles[program.Name] = title;
  }
}
`;

// #endregion

// #region 02 — Rete di casa

const NETWORK_TYPE = String.raw`using System; using System.Diagnostics; using System.Net; using System.Net.NetworkInformation; using System.Net.Sockets;
public static class NexusNetwork {
  static IPAddress router; static long seekAt = 0; static readonly Stopwatch clock = Stopwatch.StartNew();
  // Millisecondi di andata e ritorno fino al router di casa; -1 senza risposta. Nulla esce dalla rete locale.
  public static double Router() {
    if (clock.ElapsedMilliseconds >= seekAt) { router = Find(); seekAt = clock.ElapsedMilliseconds + 60000; }
    if (router == null) return -1;
    try {
      using (var ping = new Ping()) {
        var watch = Stopwatch.StartNew();
        return ping.Send(router, 400).Status == IPStatus.Success ? watch.Elapsed.TotalMilliseconds : -1;
      }
    } catch { return -1; }
  }
  static IPAddress Find() {
    foreach (var card in NetworkInterface.GetAllNetworkInterfaces()) {
      if (card.OperationalStatus != OperationalStatus.Up || (card.NetworkInterfaceType != NetworkInterfaceType.Ethernet && card.NetworkInterfaceType != NetworkInterfaceType.Wireless80211)) continue;
      foreach (var gateway in card.GetIPProperties().GatewayAddresses)
        if (gateway.Address.AddressFamily == AddressFamily.InterNetwork && !gateway.Address.Equals(IPAddress.Any)) return gateway.Address;
    }
    return null;
  }
  // [connessioni aperte, pacchetti ripetuti dall'accensione]
  public static long[] Tcp() {
    var all = IPGlobalProperties.GetIPGlobalProperties();
    var four = all.GetTcpIPv4Statistics(); var six = all.GetTcpIPv6Statistics();
    return new long[] { four.CurrentConnections + six.CurrentConnections, four.SegmentsResent + six.SegmentsResent };
  }
}
`;

// #endregion

module.exports = { PROCESS_TYPE, NETWORK_TYPE };

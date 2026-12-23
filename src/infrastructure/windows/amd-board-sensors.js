/**
 * @module infrastructure/windows/amd-board-sensors
 * @description Sensori della scheda grafica AMD letti dalla libreria del suo driver (ADL), senza permessi speciali.
 *
 * Un solo sorgente C# per il misuratore della corrente e per la telemetria di Control. Ogni uscita video compare
 * come una scheda a sé e la grafica integrata è un'altra scheda ancora: vale la prima che espone la potenza
 * dell'intera scheda, cioè quella dedicata.
 */

/** Numeri dei sensori nell'elenco ADL_PMLOG_SENSORS. */
const SENSOR = Object.freeze({
  coreMhz: 1, memoryMhz: 2, edgeC: 8, memoryC: 9, fanRpm: 14, fanPercent: 15, coreMv: 21, hotspotC: 27, busLanes: 41, boardW: 73
});

const AMD_BOARD_TYPE = String.raw`using System; using System.Runtime.InteropServices;
public static class NexusBoard {
  const int BoardPower = ${SENSOR.boardW}, Size = 2052;
  delegate IntPtr Allocate(int size);
  static readonly Allocate allocate = size => Marshal.AllocCoTaskMem(size);
  static IntPtr context = IntPtr.Zero, buffer = IntPtr.Zero; static int adapter = -1;
  [DllImport("atiadlxx.dll")] static extern int ADL2_Main_Control_Create(Allocate allocate, int connected, out IntPtr context);
  [DllImport("atiadlxx.dll")] static extern int ADL2_Adapter_NumberOfAdapters_Get(IntPtr context, out int count);
  [DllImport("atiadlxx.dll")] static extern int ADL2_New_QueryPMLogData_Get(IntPtr context, int adapter, IntPtr data);
  static bool Query(int index) {
    for (int at = 0; at < Size; at += 4) Marshal.WriteInt32(buffer, at, 0);
    Marshal.WriteInt32(buffer, 0, Size);
    return ADL2_New_QueryPMLogData_Get(context, index, buffer) == 0 && Marshal.ReadInt32(buffer, 4 + BoardPower * 8) != 0;
  }
  static bool Refresh() {
    if (context == IntPtr.Zero) { if (ADL2_Main_Control_Create(allocate, 1, out context) != 0) return false; buffer = Marshal.AllocHGlobal(8192); }
    if (adapter >= 0 && Query(adapter)) return true;
    adapter = -1;
    int count; if (ADL2_Adapter_NumberOfAdapters_Get(context, out count) != 0) return false;
    for (int index = 0; index < count; index++) if (Query(index)) { adapter = index; return true; }
    return false;
  }
  // -1 dove il sensore non c'è.
  static int Value(int sensor) { return Marshal.ReadInt32(buffer, 4 + sensor * 8) == 0 ? -1 : Marshal.ReadInt32(buffer, 8 + sensor * 8); }
  public static int Read() { return Refresh() ? Value(BoardPower) : -1; }
  public static int[] ReadAll(int[] sensors) {
    var values = new int[sensors.Length]; bool ready = Refresh();
    for (int index = 0; index < sensors.Length; index++) values[index] = ready ? Value(sensors[index]) : -1;
    return values;
  }
}`;

module.exports = { AMD_BOARD_TYPE, SENSOR };

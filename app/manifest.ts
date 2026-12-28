
export default function manifest() {
  return { name: "NexusNXS", short_name: "NexusNXS", description: "AI privata, protetta e connessa per PC e web.", start_url: "/", display: "standalone", background_color: "#020405", theme_color: "#52EEF0", lang: "it", categories: ["productivity", "utilities"], icons: [{ src: "/nexus-icon.png?v=nexusnxs-4", sizes: "1024x1024", type: "image/png", purpose: "any" }, { src: "/nexus-icon-full.png?v=nexusnxs-4", sizes: "512x512", type: "image/png", purpose: "maskable" }] };
}

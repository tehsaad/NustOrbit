import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Orbit",
    short_name: "Orbit",
    description: "Everything in sync. Nothing forgotten.",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#fbf6ee",
    theme_color: "#1f6f50",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}

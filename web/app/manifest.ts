import type { MetadataRoute } from "next";

/** Lets people add Nabloki to the phone's home screen, like an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Nabloki",
    short_name: "Nabloki",
    description: "AI influencer marketing: the agent works, you decide.",
    start_url: "/app",
    display: "standalone",
    background_color: "#0b0b0f",
    theme_color: "#0b0b0f",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}

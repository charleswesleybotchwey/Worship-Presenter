import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    // the built-in renderer's fonts are used by the screens too
    fs: { allow: [".."] }, port: 5173, strictPort: true },
  build: { target: "es2021", outDir: "dist" },
});

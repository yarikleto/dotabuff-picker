import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  base: "./",
  // A preview pane that starts the server hands it a free port in PORT and has
  // its own browser, so parallel worktrees neither collide nor pop a tab open.
  server: {
    ...(process.env.PORT
      ? { port: Number(process.env.PORT), strictPort: true, open: false }
      : { port: 5180, open: true }),
    // `npm run dev -- --mode voice` beside `npm run voice`: the page from here, the ears from there.
    proxy: { "/voice": "http://127.0.0.1:5190" },
  },
  build: { outDir: "dist", target: "es2022" },
});

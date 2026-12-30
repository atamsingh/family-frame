import preact from "@preact/preset-vite";
import { defineConfig } from "vite";

export default defineConfig({
  root: "src/web",
  plugins: [preact()],
  build: { outDir: "../../dist", emptyOutDir: true, rolldownOptions: { input: ["src/web/index.html", "src/web/phone.html"] } },
});

import { defineConfig } from "vite";

// base "./": the app works from any folder, e.g. https://<user>.github.io/Homie-Smart-Home/
export default defineConfig({ base: "./", build: { outDir: "dist", target: "es2022" } });

import { existsSync, readFileSync } from "node:fs";
const p = "C:\\Users\\charl\\AppData\\Roaming\\dsh-tauri\\dependencies\\dsh\\core.asar\\node_modules\\@deepseek-ai\\dsh-web-app\\presets\\ptc.patch.yml";
console.log(JSON.stringify(p));
console.log("exists:", existsSync(p));
try { console.log("bytes:", readFileSync(p, "utf8").length); } catch (e) { console.log("ERR:", e.message); }
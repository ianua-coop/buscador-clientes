// Servidor local. Carga el .env y delega en server.js.
// Uso: npm run dev  ->  http://localhost:3000
// Coolify no usa este archivo: el contenedor ejecuta server.js.
import "dotenv/config";
import { iniciar } from "./server.js";

iniciar({
  registrar: false,
  alListo(port) {
    console.log(`Servidor local en http://localhost:${port}`);
  },
});

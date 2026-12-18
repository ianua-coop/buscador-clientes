// Servidor de producción (Coolify: node server.js).
// No lee .env: las variables las inyecta el entorno del contenedor.
// En local se arranca desde dev-server.js, que sí carga el .env.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const PORT = process.env.PORT || 3000;
// El proxy de Coolify entra por la red del contenedor, no por localhost.
const HOST = "0.0.0.0";
// Tope del JSON de /api/guardar. Un pedido más grande se corta antes de llenar la memoria.
const MAX_CUERPO = 8 * 1024 * 1024;
const RUTAS_API = new Set(["buscar", "guardar", "uso", "exportar", "analizar", "perfiles", "reauditar", "analisis"]);

function adapt(req, res, rawBody) {
  try {
    req.body = rawBody ? JSON.parse(rawBody) : {};
  } catch {
    req.body = {};
  }
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (obj) => {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify(obj));
  };
}

function leerCuerpo(req) {
  return new Promise((resolveCuerpo, reject) => {
    const partes = [];
    let bytes = 0;
    let cerrado = false;
    const fallar = (err) => {
      if (cerrado) return;
      cerrado = true;
      reject(err);
    };
    req.on("data", (chunk) => {
      if (cerrado) return;
      bytes += chunk.length;
      if (bytes > MAX_CUERPO) {
        // Pausar y responder antes de cerrar el socket: destroy() tira la respuesta si va primero.
        req.pause();
        const err = new Error("El pedido es demasiado grande");
        err.status = 413;
        fallar(err);
        return;
      }
      partes.push(chunk);
    });
    req.on("end", () => {
      if (cerrado) return;
      cerrado = true;
      resolveCuerpo(Buffer.concat(partes).toString("utf8"));
    });
    req.on("error", fallar);
  });
}

export function iniciar({ alListo, registrar = true } = {}) {
  const server = http.createServer(async (req, res) => {
    const t0 = Date.now();
    let pathname = "/";
    try {
      pathname = new URL(req.url, "http://localhost").pathname;
    } catch {
      res.statusCode = 400;
      return res.end("Pedido inválido");
    }

    if (registrar && pathname !== "/salud") {
      res.on("finish", () => {
        console.log(`${req.method} ${pathname} ${res.statusCode} ${Date.now() - t0}ms`);
      });
    }

    res.setHeader("X-Content-Type-Options", "nosniff");

    if (req.method === "GET" && pathname === "/salud") {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      return res.end(JSON.stringify({ ok: true }));
    }

    const api = pathname.match(/^\/api\/([a-z]+)$/)?.[1];
    if (api && RUTAS_API.has(api)) {
      let raw = "";
      try {
        raw = await leerCuerpo(req);
      } catch (err) {
        if (res.headersSent || res.writableEnded) return;
        const status = err.status || 400;
        res.statusCode = status;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ error: status === 413 ? err.message : "No se pudo leer el pedido" }), () => req.destroy());
        return;
      }
      adapt(req, res, raw);
      try {
        const { default: handler } = await import(`./api/${api}.js`);
        await handler(req, res);
      } catch (err) {
        console.error(err);
        if (!res.headersSent) res.status(500).json({ error: err.message });
        else res.end();
      }
      return;
    }

    const PAGINAS = { "/": "index.html", "/index.html": "index.html", "/privacidad.html": "privacidad.html" };
    if (req.method === "GET" && PAGINAS[pathname]) {
      try {
        const html = await readFile(new URL(`./public/${PAGINAS[pathname]}`, import.meta.url));
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        return res.end(html);
      } catch (err) {
        console.error(err);
        res.statusCode = 500;
        return res.end("Error al leer la página");
      }
    }

    res.statusCode = 404;
    res.end("No encontrado");
  });

  // Las búsquedas responden en streaming durante varios minutos. El timeout
  // por defecto de Node (5 min) las cortaría aunque el proxy las deje pasar.
  server.requestTimeout = 0;
  server.timeout = 0;

  server.listen(PORT, HOST, () => {
    if (alListo) alListo(PORT);
    else console.log(`Servidor en http://${HOST}:${PORT}`);
    if (!process.env.APP_PASSWORD) {
      console.warn("Aviso: falta APP_PASSWORD; la API va a rechazar todas las búsquedas.");
    }
  });

  // Coolify manda SIGTERM al redeployar. Dejamos de aceptar conexiones y, si queda
  // una búsqueda larga, salimos igual a los 10 s para no trabar el reemplazo.
  function cerrar() {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 10_000).unref();
  }
  process.on("SIGTERM", cerrar);
  process.on("SIGINT", cerrar);

  return server;
}

const entrada = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (entrada === import.meta.url) iniciar();

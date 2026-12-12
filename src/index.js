
const VERSION = "1.1";

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type"
        }
      });
    }

    if (request.method !== "GET") {
      return json({ error: "Metodo no permitido" }, 405);
    }

    if (url.pathname === "/") {
      return json({
        servicio: "LE-TV Cloud",
        estado: "activo",
        version: VERSION
      });
    }

    if (url.pathname === "/api/status") {
      return json({
        estado: "correcto",
        mensaje: "Servidor LE-TV funcionando",
        version: VERSION
      });
    }

    if (url.pathname === "/api/db/test") {
      try {
        if (!env.DB) {
          return json({
            estado: "error",
            mensaje: "Base de datos D1 no conectada"
          }, 503);
        }

        const result = await env.DB
          .prepare("SELECT 1 AS conexion")
          .first();

        return json({
          estado: "correcto",
          mensaje: "Conexion con D1 funcionando",
          base_datos: "le-tv-database",
          conexion: result.conexion === 1
        });

      } catch (error) {
        return json({
          estado: "error",
          mensaje: "No se pudo conectar con D1"
        }, 500);
      }
    }

    return json({
      error: "Ruta no encontrada"
    }, 404);
  }
};

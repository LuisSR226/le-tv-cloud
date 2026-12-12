const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400"
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS }
  });
}

function getBearer(request) {
  const value = request.headers.get("Authorization") || "";
  return value.startsWith("Bearer ") ? value.slice(7).trim() : "";
}

function authorized(request, env) {
  return Boolean(env.API_KEY) && getBearer(request) === env.API_KEY;
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function validText(value, max = 500) {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
}

function validHttpUrl(value) {
  if (!validText(value, 4000)) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

async function handle(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/$/, "") || "/";
  const method = request.method.toUpperCase();

  if (method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (path === "/") {
    return json({ servicio: "LE-TV Cloud", estado: "activo", version: "1.1", api: "/api/status" });
  }

  if (path === "/api/status" && method === "GET") {
    if (!env.DB) return json({ estado: "error", mensaje: "La base de datos D1 no está vinculada" }, 503);
    try {
      await env.DB.prepare("SELECT 1 AS conexion").first();
      return json({ estado: "correcto", mensaje: "Conexion con D1 funcionando", base_datos: "le-tv-database", conexion: true });
    } catch (error) {
      return json({ estado: "error", mensaje: "No se pudo consultar D1", detalle: error.message }, 503);
    }
  }

  if (!env.DB) return json({ error: "Base de datos D1 no configurada" }, 503);
  if (!env.API_KEY) return json({ error: "Falta configurar el secreto API_KEY en Cloudflare" }, 503);
  if (!authorized(request, env)) return json({ error: "No autorizado. Envía Authorization: Bearer TU_API_KEY" }, 401);

  try {
    // PLAYLISTS: GET /api/playlists | POST /api/playlists | DELETE /api/playlists/:id
    if (path === "/api/playlists" && method === "GET") {
      const result = await env.DB.prepare(
        "SELECT id, name, playlist_url, playlist_type, created_at FROM playlists ORDER BY id DESC"
      ).all();
      return json({ ok: true, total: result.results.length, playlists: result.results });
    }

    if (path === "/api/playlists" && method === "POST") {
      const body = await readJson(request);
      if (!body || !validText(body.name, 200) || !validHttpUrl(body.playlist_url)) {
        return json({ error: "Envía name y playlist_url válidos (URL http/https)" }, 400);
      }
      const type = validText(body.playlist_type, 30) ? body.playlist_type.trim() : "m3u";
      const result = await env.DB.prepare(
        "INSERT INTO playlists (name, playlist_url, playlist_type) VALUES (?, ?, ?) RETURNING id, name, playlist_url, playlist_type, created_at"
      ).bind(body.name.trim(), body.playlist_url.trim(), type).first();
      return json({ ok: true, playlist: result }, 201);
    }

    let match = path.match(/^\/api\/playlists\/(\d+)$/);
    if (match && method === "DELETE") {
      const result = await env.DB.prepare("DELETE FROM playlists WHERE id = ?").bind(Number(match[1])).run();
      return result.meta.changes ? json({ ok: true, eliminado: Number(match[1]) }) : json({ error: "Lista no encontrada" }, 404);
    }

    // CATEGORIES: GET /api/categories | POST /api/categories
    if (path === "/api/categories" && method === "GET") {
      const result = await env.DB.prepare("SELECT id, name, category_type FROM categories ORDER BY name").all();
      return json({ ok: true, total: result.results.length, categories: result.results });
    }

    if (path === "/api/categories" && method === "POST") {
      const body = await readJson(request);
      if (!body || !validText(body.name, 200) || !validText(body.category_type, 40)) {
        return json({ error: "Envía name y category_type" }, 400);
      }
      const result = await env.DB.prepare(
        "INSERT INTO categories (name, category_type) VALUES (?, ?) RETURNING id, name, category_type"
      ).bind(body.name.trim(), body.category_type.trim()).first();
      return json({ ok: true, category: result }, 201);
    }

    // CONTENT: GET /api/content?type=movie | POST /api/content | DELETE /api/content/:id
    if (path === "/api/content" && method === "GET") {
      const type = url.searchParams.get("type");
      let query = "SELECT content.id, content.title, content.content_type, content.category_id, categories.name AS category_name, content.source_url, content.poster_url FROM content LEFT JOIN categories ON categories.id = content.category_id ORDER BY content.id DESC LIMIT 1000";
      let result;
      if (type) {
        result = await env.DB.prepare(
          "SELECT content.id, content.title, content.content_type, content.category_id, categories.name AS category_name, content.source_url, content.poster_url FROM content LEFT JOIN categories ON categories.id = content.category_id WHERE content.content_type = ? ORDER BY content.id DESC LIMIT 1000"
        ).bind(type).all();
      } else {
        result = await env.DB.prepare(query).all();
      }
      return json({ ok: true, total: result.results.length, content: result.results });
    }

    if (path === "/api/content" && method === "POST") {
      const body = await readJson(request);
      if (!body || !validText(body.title, 300) || !validText(body.content_type, 40)) {
        return json({ error: "Envía title y content_type" }, 400);
      }
      if (body.source_url && !validHttpUrl(body.source_url)) return json({ error: "source_url debe ser una URL http/https" }, 400);
      if (body.poster_url && !validHttpUrl(body.poster_url)) return json({ error: "poster_url debe ser una URL http/https" }, 400);
      const categoryId = body.category_id == null ? null : Number(body.category_id);
      if (categoryId !== null && (!Number.isInteger(categoryId) || categoryId < 1)) return json({ error: "category_id no válido" }, 400);
      const result = await env.DB.prepare(
        "INSERT INTO content (title, content_type, category_id, source_url, poster_url) VALUES (?, ?, ?, ?, ?) RETURNING id, title, content_type, category_id, source_url, poster_url"
      ).bind(body.title.trim(), body.content_type.trim(), categoryId, body.source_url || null, body.poster_url || null).first();
      return json({ ok: true, content: result }, 201);
    }

    match = path.match(/^\/api\/content\/(\d+)$/);
    if (match && method === "DELETE") {
      const result = await env.DB.prepare("DELETE FROM content WHERE id = ?").bind(Number(match[1])).run();
      return result.meta.changes ? json({ ok: true, eliminado: Number(match[1]) }) : json({ error: "Contenido no encontrado" }, 404);
    }

    // DEVICES: POST /api/devices/register | GET /api/devices
    if (path === "/api/devices/register" && method === "POST") {
      const body = await readJson(request);
      if (!body || !validText(body.device_id, 200) || !validText(body.device_name, 200)) {
        return json({ error: "Envía device_id y device_name" }, 400);
      }
      const result = await env.DB.prepare(
        "INSERT INTO devices (device_name, device_id, last_seen) VALUES (?, ?, CURRENT_TIMESTAMP) ON CONFLICT(device_id) DO UPDATE SET device_name = excluded.device_name, last_seen = CURRENT_TIMESTAMP RETURNING id, device_name, device_id, last_seen"
      ).bind(body.device_name.trim(), body.device_id.trim()).first();
      return json({ ok: true, device: result }, 201);
    }

    if (path === "/api/devices" && method === "GET") {
      const result = await env.DB.prepare("SELECT id, user_id, device_name, device_id, last_seen FROM devices ORDER BY last_seen DESC").all();
      return json({ ok: true, total: result.results.length, devices: result.results });
    }

    // SETTINGS: GET /api/settings | PUT /api/settings/:key
    if (path === "/api/settings" && method === "GET") {
      const result = await env.DB.prepare("SELECT setting_key, setting_value FROM settings ORDER BY setting_key").all();
      return json({ ok: true, settings: result.results });
    }

    match = path.match(/^\/api\/settings\/([a-zA-Z0-9_.-]{1,100})$/);
    if (match && method === "PUT") {
      const body = await readJson(request);
      if (!body || typeof body.setting_value !== "string" || body.setting_value.length > 5000) {
        return json({ error: "Envía setting_value como texto (máximo 5000 caracteres)" }, 400);
      }
      const result = await env.DB.prepare(
        "INSERT INTO settings (setting_key, setting_value) VALUES (?, ?) ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value RETURNING setting_key, setting_value"
      ).bind(match[1], body.setting_value).first();
      return json({ ok: true, setting: result });
    }

    return json({ error: "Ruta no encontrada", ruta: path, metodo: method }, 404);
  } catch (error) {
    return json({ error: "Error interno del servidor", detalle: error.message }, 500);
  }
}

export default {
  async fetch(request, env) {
    return handle(request, env);
  }
};

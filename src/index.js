
export default {
  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === "/") {
      return Response.json({
        servicio: "LE-TV Cloud",
        estado: "activo",
        version: "1.0"
      });
    }

    if (url.pathname === "/api/status") {
      return Response.json({
        estado: "correcto",
        mensaje: "Servidor LE-TV funcionando"
      });
    }

    return Response.json({
      error: "Ruta no encontrada"
    }, { status: 404 });
  }
};

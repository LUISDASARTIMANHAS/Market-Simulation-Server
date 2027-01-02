// PAGES MANAGER, NÃƒO USAR LOGICA AQUI, APENAS GERENCIAR AS ROTAS E CHAMAR AS FUNÃ‡Ã•ES DE OUTROS ARQUIVOS, SISTEMA CONTROLADOR DE ROTAS DE PAGINAS, MANTENHA O COMENTARIO DE ORIENTAÃ‡ÃƒO
// POR EXEMPLO router.use("/api/ENDPOINT",arquivoDeCrudDeRotas);
import  express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
const router = express.Router();
const ROOT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIRECTORY = path.join(ROOT_DIRECTORY, "public");

router.get("/", (req, res) => {
  res.sendFile(path.join(PUBLIC_DIRECTORY, "index.html"));
});

router.get(
  [
    "/dashboard.html",
    "/charts.html",
    "/wallet.html",
    "/buy.html",
    "/sell.html",
    "/login.html",
    "/admin.html",
    "/cluster.html",
  ],
  (req, res) => {
    res.redirect(301, req.path.replace(/\.html$/, ""));
  },
);

router.use(express.static(PUBLIC_DIRECTORY, { index: "index.html" }));

export default router;

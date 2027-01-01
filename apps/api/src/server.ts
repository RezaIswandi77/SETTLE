import "dotenv/config";
import { app } from "./app.js";
const port = Number(process.env.API_PORT ?? 4000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("API_PORT harus berupa port TCP yang valid.");
app.listen(port, () => console.log(`SETTLE API berjalan pada http://localhost:${port}`));

import express, { Application, Request, Response } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import path from "path";
import fs from "fs";
import morgan from "morgan";
import notFound from "./errors/notFound";
import globalErrorHandler from "./errors/globalErrorhandler";
import router from "./app/routes";
import config from "./app/config";
import { swaggerRouter } from "./app/docs/swagger";

const app: Application = express();

const corsOptions = {
    origin: ["http://localhost:3000", "http://localhost:3001", "http://localhost:3075"],
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "x-device-id", "x-turnstile-token", "cf-turnstile-response"],
    credentials: true,
};

app.use(morgan("dev"));
app.use(cors(corsOptions));

app.use(express.json({ limit: "25mb" }));
app.use(express.urlencoded({ extended: true, limit: "25mb" }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, "../public"), { index: false }));
app.use("/uploads", express.static(path.join(__dirname, "../uploads")));

app.get("/", (req: Request, res: Response) => {
    const indexPath = path.join(__dirname, "../public/index.html");
    fs.readFile(indexPath, "utf8", (err, html) => {
        if (err) {
            return res.status(500).send("Error loading status page");
        }
        const env = config.node_env || "production";
        const port = config.port || "5000";
        const formattedEnv = env.charAt(0).toUpperCase() + env.slice(1).toLowerCase();

        const modifiedHtml = html.replace("{{NODE_ENV}}", formattedEnv).replace("{{PORT}}", String(port));

        res.send(modifiedHtml);
    });
});

// API Documentation (Swagger UI)
app.use("/api-docs", swaggerRouter);

app.use("/api/v1", router);

app.use(notFound);
app.use(globalErrorHandler);

export default app;

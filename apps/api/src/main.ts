import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { AppModule } from "./app.module.js";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  app.setGlobalPrefix("api");
  const allowedOrigins = new Set<string>(
    [
      process.env.WEB_PUBLIC_URL,
      ...(process.env.NODE_ENV !== "production"
        ? ["http://localhost:3100", "http://localhost:3000"]
        : []),
    ].filter((v): v is string => Boolean(v)),
  );
  app.enableCors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.has(origin)) {
        callback(null, true);
      } else {
        callback(new Error("Not allowed by CORS"), false);
      }
    },
    credentials: true,
  });
  app.enableShutdownHooks();

  // AAL2 requests carry the selfie as base64 alongside the embedding, which is
  // far larger than Express's 100 kB default. Registered before Nest's own
  // parser during init(), so this limit wins.
  app.useBodyParser("json", { limit: "6mb" });

  if (process.env.NODE_ENV !== "production") {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle("RFApp API")
        .setDescription(
          "Attendance + HR platform. AAL1 = fingerprint session, AAL2 = fingerprint + selfie + location.",
        )
        .setVersion("0.1.0")
        .addBearerAuth({ type: "http", scheme: "bearer", bearerFormat: "JWT" })
        .addApiKey({ type: "apiKey", in: "header", name: "X-Action-Token" }, "action-token")
        .build(),
    );
    SwaggerModule.setup("docs", app, document);
  }

  const port = Number(process.env.API_PORT ?? 4100);
  await app.listen(port);
  Logger.log(`API ready at http://localhost:${port}/api`, "Bootstrap");
  Logger.log(`OpenAPI docs at http://localhost:${port}/docs`, "Bootstrap");
}

void bootstrap();

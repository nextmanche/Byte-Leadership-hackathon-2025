import pino from "pino";

const isTty = process.stdout.isTTY;

export const log = pino({
  level: process.env.LOG_LEVEL ?? "info",
  transport: isTty
    ? { target: "pino-pretty", options: { colorize: true, translateTime: "HH:MM:ss" } }
    : undefined,
});

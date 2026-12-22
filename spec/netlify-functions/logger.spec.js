import {describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi} from "vitest";
import {setupMongo, teardownMongo, cleanCollections} from '../shared/mongoSetup.js';

describe("logger", () => {
    let db, mongo, logger, setLogLevel;

    beforeAll(async () => {
        mongo = await setupMongo();
        ({db} = mongo);
        const mod = await import("../../netlify/shared/logger.mjs");
        logger = mod.logger;
        const settingsMod = await import("../../netlify/shared/settings.mjs");
        setLogLevel = settingsMod.setLogLevel;
    });

    beforeEach(async () => {
        await setLogLevel("debug");
        process.env.CONTEXT = "production";
        process.env.POSTMARK_SERVER_TOKEN = "test-postmark-token";
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ok: true}));
    });

    afterEach(async () => {
        vi.unstubAllGlobals();
        delete process.env.CONTEXT;
        delete process.env.POSTMARK_SERVER_TOKEN;
        await cleanCollections(db, "logs", "settings");
    });

    const alertEmails = () => fetch.mock.calls
        .filter(([url]) => url === "https://api.postmarkapp.com/email")
        .map(([, init]) => JSON.parse(init.body));

    describe("error alerts", () => {
        it("emails the admin an alert naming the error and its details", async () => {
            await logger.error("Exchange email send failures", {endpoint: "POST /api/exchange", exchangeId: "ex-1"});

            const [email] = alertEmails();
            expect(alertEmails()).toHaveLength(1);
            expect(email.To).toBe("alex@gift-exchange-generator.com");
            expect(email.Subject).toBe("Gift Exchange error: Exchange email send failures");
            expect(email.HtmlBody).toContain("POST /api/exchange");
            expect(email.HtmlBody).toContain("ex-1");
        });

        it("shows request context in the alert", async () => {
            await logger.error("Something broke", {ip: "1.2.3.4", handlerStarted: false, requestId: "req-1"});

            const [{HtmlBody}] = alertEmails();
            expect(HtmlBody).toContain("<strong>IP:</strong> 1.2.3.4");
            expect(HtmlBody).toContain("<strong>Request ID:</strong> req-1");
            expect(HtmlBody).toContain("nothing was saved");
        });

        it("keeps alert-only details out of the console and saved log", async () => {
            await logger.error("Something broke", {body: {recipient: "[redacted]"}}, {body: {recipient: "Whitney"}});

            expect(alertEmails()[0].HtmlBody).toContain("Whitney");
            const doc = await db.collection("logs").findOne({message: "Something broke"});
            expect(doc.metadata.body).toEqual({recipient: "[redacted]"});
            expect(JSON.stringify(mongo.consoleErrorSpy.mock.calls)).not.toContain("Whitney");
        });

        it("does not email alerts for warnings", async () => {
            vi.spyOn(console, "warn").mockImplementation(() => {});
            await logger.warn("Rate limit exceeded");
            expect(alertEmails()).toHaveLength(0);
        });

        it("records a failed alert send as an error log without alerting again", async () => {
            fetch.mockResolvedValue({ok: false, status: 500, text: async () => "boom"});

            await logger.error("Something broke");

            expect(alertEmails()).toHaveLength(1);
            const doc = await db.collection("logs").findOne({message: "Failed to send error-alert email"});
            expect(doc.level).toBe("error");
            expect(doc.metadata).toEqual(expect.objectContaining({
                alertFor: "Something broke",
                error: expect.stringContaining("500"),
            }));
        });
    });

    afterAll(async () => {
        await teardownMongo(mongo);
    });

    it("writes a warn log to the logs collection", async () => {
        await logger.warn("Rate limit exceeded", {endpoint: "/api/auth-code", ip: "1.2.3.4", count: 4});
        const doc = await db.collection("logs").findOne({message: "Rate limit exceeded"});
        expect(doc).not.toBeNull();
        expect(doc.level).toBe("warn");
        expect(doc.endpoint).toBe("/api/auth-code");
        expect(doc.ip).toBe("1.2.3.4");
        expect(doc.metadata).toEqual({count: 4});
        expect(doc.timestamp).toBeInstanceOf(Date);
    });

    it("writes an info log with no context", async () => {
        await logger.info("Request received");
        const doc = await db.collection("logs").findOne({message: "Request received"});
        expect(doc).not.toBeNull();
        expect(doc.level).toBe("info");
        expect(doc.endpoint).toBeNull();
        expect(doc.ip).toBeNull();
        expect(doc.metadata).toEqual({});
    });

    it("writes an error log", async () => {
        await logger.error("Unhandled error", {endpoint: "POST /api/test", stack: "Error: boom"});
        const doc = await db.collection("logs").findOne({message: "Unhandled error"});
        expect(doc).not.toBeNull();
        expect(doc.level).toBe("error");
        expect(doc.metadata).toEqual({stack: "Error: boom"});
    });

    it("calls console.warn for warn level", async () => {
        const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
        await logger.warn("Origin rejected", {origin: "https://evil.com"});
        expect(spy).toHaveBeenCalledWith("Origin rejected", expect.objectContaining({origin: "https://evil.com"}));
        spy.mockRestore();
    });

    it("calls console.log for info level", async () => {
        // console.log is already mocked by setupMongo
        await logger.info("Request received");
        expect(mongo.consoleLogSpy).toHaveBeenCalledWith("Request received");
    });

    it("calls console.error for error level", async () => {
        // console.error is already mocked by setupMongo
        await logger.error("Something broke");
        expect(mongo.consoleErrorSpy).toHaveBeenCalledWith("Something broke");
    });

    it("does not throw when DB write fails", async () => {
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const mod = await import("../../netlify/shared/db.mjs");
        const spy = vi.spyOn(mod, 'getLogsCollection').mockRejectedValueOnce(new Error("DB unavailable"));
        await expect(logger.warn("Should not throw")).resolves.not.toThrow();
        spy.mockRestore();
        warnSpy.mockRestore();
    });

    it("reports a failed DB write to console.error instead of hiding it", async () => {
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const mod = await import("../../netlify/shared/db.mjs");
        const spy = vi.spyOn(mod, 'getLogsCollection').mockRejectedValueOnce(new Error("DB unavailable"));
        await logger.warn("Lost log");
        expect(mongo.consoleErrorSpy).toHaveBeenCalledWith("Failed to persist log", expect.objectContaining({
            message: "Lost log",
            error: "DB unavailable",
        }));
        spy.mockRestore();
        warnSpy.mockRestore();
    });

    it("skips console output and db insert when level is below threshold", async () => {
        await setLogLevel("warn");
        await logger.info("Should be suppressed");
        expect(mongo.consoleLogSpy).not.toHaveBeenCalledWith("Should be suppressed");
        const doc = await db.collection("logs").findOne({message: "Should be suppressed"});
        expect(doc).toBeNull();
    });

    it("logs when level is at or above threshold", async () => {
        await setLogLevel("warn");
        const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
        await logger.warn("Should be logged");
        const doc = await db.collection("logs").findOne({message: "Should be logged"});
        expect(doc).not.toBeNull();
        spy.mockRestore();
    });

    it("fails open (logs everything) when settings lookup fails", async () => {
        const dbMod = await import("../../netlify/shared/db.mjs");
        const spy = vi.spyOn(dbMod, "getSettingsCollection").mockRejectedValueOnce(new Error("DB down"));
        await logger.info("Should still log");
        const doc = await db.collection("logs").findOne({message: "Should still log"});
        expect(doc).not.toBeNull();
        spy.mockRestore();
    });
});

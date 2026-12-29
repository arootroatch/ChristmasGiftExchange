import {MongoClient, ObjectId} from "mongodb";
import repl from "node:repl";
import readline from "node:readline";
import fs from "node:fs";
import {dashboardPath} from "../netlify/shared/links.mjs";
import {lookupExchanges, exchangeLines} from "./exchangeLookup.mjs";

const ENV_FILES = {
    dev: ".env.local",
    prod: ".env",
};

function readUri(envFile) {
    const content = fs.readFileSync(envFile, "utf-8");
    const match = content.match(/^MONGO_DB_URI="(.+)"$/m);
    if (!match) throw new Error(`MONGO_DB_URI not found in ${envFile}`);
    return match[1];
}

function readDbName(envFile) {
    const content = fs.readFileSync(envFile, "utf-8");
    const match = content.match(/^MONGODB_DATABASE="(.+)"$/m);
    return match ? match[1] : "gift-exchange";
}

async function find(collection, query = {}) {
    return collection.find(query).toArray();
}

async function findOne(collection, query = {}) {
    return collection.findOne(query);
}

function printLookup(r, db, input, options, printUserExchange) {
    (async () => {
        const matches = await lookupExchanges(db, input, options);
        if (matches.length === 0) console.log("No exchange or user found");
        for (const {user, exchanges} of matches) {
            if (user) console.log(`\n${user.name} (${user.email})`);
            if (exchanges.length === 0) console.log("  No exchanges");
            for (const ex of exchanges) {
                if (user && printUserExchange) await printUserExchange(user, ex);
                else console.log((await exchangeLines(db, ex)).join("\n"));
            }
        }
        console.log();
    })().catch(console.error)
        .finally(() => r.displayPrompt());
}

function userExchangeData(r, db, input) {
    const usersCol = db.collection("users");
    const nameOf = async (id) => (await usersCol.findOne({_id: id}))?.name ?? id.toString();

    printLookup(r, db, input, {}, async (user, ex) => {
        console.log(`\n  Exchange: ${ex.exchangeId}`);
        console.log(`    Dashboard: http://localhost:8888${dashboardPath()}`);
        if (ex.organizer?.equals(user._id)) console.log("    Organizer: yes");
        const giving = ex.assignments?.find(a => a.giverId?.equals(user._id));
        if (giving) console.log(`    Recipient: ${await nameOf(giving.recipientId)}`);
        const receiving = ex.assignments?.find(a => a.recipientId?.equals(user._id));
        if (receiving) console.log(`    Secret Santa: ${await nameOf(receiving.giverId)}`);
    });
}

export function startRepl(db, client, onExit) {
    console.log("\nREPL ready. Available: db, users, exchanges, ObjectId, find(), findOne(), userExchangeData(), latestExchangeResults(), allExchangeResults(), latestOrganizedExchangeResults(), allOrganizedExchangeResults()");
    console.log("Example: await find(users, {name: 'Alice'})");
    console.log("Example: await find(exchanges, {participants: new ObjectId('...')})");
    console.log("The exchange functions take an exchange ID, an email or name (participant or organizer), or a user query:");
    console.log("Example: latestExchangeResults('5ddce3d2-ffbc-...')");
    console.log("Example: userExchangeData('alice@example.com') or userExchangeData({name: 'Alice'})");
    console.log("Example: latestExchangeResults('alice@example.com') or allExchangeResults({name: 'Alice'})");
    console.log("Example: latestOrganizedExchangeResults('alice@example.com') or allOrganizedExchangeResults({name: 'Alice'})\n");

    const r = repl.start({prompt: "dev-db> ", useGlobal: true});
    r.context.db = db;
    r.context.users = db.collection("users");
    r.context.exchanges = db.collection("exchanges");
    r.context.find = find;
    r.context.findOne = findOne;
    r.context.ObjectId = ObjectId;
    r.context.userExchangeData = (input) => userExchangeData(r, db, input);
    r.context.latestExchangeResults = (input) => printLookup(r, db, input, {latestOnly: true});
    r.context.allExchangeResults = (input) => printLookup(r, db, input, {latestOnly: false});
    r.context.latestOrganizedExchangeResults = (input) => printLookup(r, db, input, {latestOnly: true, organizedOnly: true});
    r.context.allOrganizedExchangeResults = (input) => printLookup(r, db, input, {latestOnly: false, organizedOnly: true});

    r.on("exit", async () => {
        console.log("\nShutting down...");
        await client.close();
        if (onExit) await onExit();
        process.exit(0);
    });
}

async function connectAndStartRepl(env) {
    const envFile = ENV_FILES[env];
    if (!envFile) {
        console.error(`Unknown environment "${env}". Available: ${Object.keys(ENV_FILES).join(", ")}`);
        process.exit(1);
    }
    const uri = readUri(envFile);
    const dbName = readDbName(envFile);

    console.log(`Connecting to ${env} (${envFile})...`);
    const client = new MongoClient(uri);
    await client.connect();
    const db = client.db(dbName);
    console.log(`Connected to ${dbName}`);

    startRepl(db, client);
}

function promptForEnv() {
    const envs = Object.keys(ENV_FILES);
    const rl = readline.createInterface({input: process.stdin, output: process.stdout});
    rl.question(`Which environment? (${envs.join(", ")}): `, (answer) => {
        rl.close();
        connectAndStartRepl(answer.trim()).catch(console.error);
    });
}

const env = process.argv[2];
if (env) {
    connectAndStartRepl(env).catch(console.error);
} else if (process.argv[1]?.endsWith("repl.mjs")) {
    promptForEnv();
}

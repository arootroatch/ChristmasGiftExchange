import {MongoClient} from "mongodb";

let clientPromise = null;
let connectionFailed = false;

function connect() {
    clientPromise ??= new MongoClient(process.env.MONGO_DB_URI, {
        serverSelectionTimeoutMS: 5000,
        connectTimeoutMS: 10000,
    }).connect().catch((error) => {
        connectionFailed = true;
        throw error;
    });
    return clientPromise;
}

// Called once per request. A failed connection stays failed for the rest of its request, because
// waiting on another attempt for each log write could time out before the error alert is sent.
export function retryFailedConnection() {
    if (!connectionFailed) return;
    connectionFailed = false;
    clientPromise = null;
}

let _testDb;
export function _setTestDb(db) { _testDb = db; }

export async function getDb() {
    if (_testDb) return _testDb;
    try {
        const client = await connect();
        return client.db(process.env.MONGODB_DATABASE);
    } catch (error) {
        throw new Error("Database unavailable", {cause: error});
    }
}

export async function getUsersCollection() {
    const db = await getDb();
    return db.collection("users");
}

export async function getExchangesCollection() {
    const db = await getDb();
    return db.collection("exchanges");
}

export async function getRateLimitsCollection() {
    const db = await getDb();
    return db.collection("rateLimits");
}

export async function getAuthCodesCollection() {
    const db = await getDb();
    return db.collection("authCodes");
}

export async function getLogsCollection() {
    const db = await getDb();
    return db.collection("logs");
}

export async function getSettingsCollection() {
    const db = await getDb();
    return db.collection("settings");
}

export async function getLinkExchangesCollection() {
    const db = await getDb();
    return db.collection("linkExchanges");
}

export async function getResultsExchangesCollection() {
    const db = await getDb();
    return db.collection("resultsExchanges");
}

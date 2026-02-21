const express = require("express");
const { MongoClient } = require("mongodb");
const cors = require("cors");
const axios = require("axios");
require("dotenv").config();

const app = express();
const port = process.env.PORT || 4000;

app.use(cors());
app.use(express.json());

const client = new MongoClient(process.env.MONGODB_URI);
let db, newsCollection, isConnected = false;

async function connectDB() {
    if (isConnected) return;
    try {
        await client.connect();
        db = client.db("Developer-Look");
        newsCollection = db.collection("news");
        await newsCollection.createIndex({ pubDate: -1 });
        await newsCollection.createIndex({ link: 1 }, { unique: true });
        isConnected = true;
        console.log("✅ Connected to MongoDB");
    } catch (error) {
        console.error("❌ MongoDB Error:", error);
    }
}

async function fetchAndStoreNews(country = "us", category = null, language = "en") {
    try {
        await connectDB();

        const params = {
            apikey: process.env.NEWS_API_KEY,
            country: country || "us",
            language: language || "en",
        };

        if (category && category !== "") params.category = category;

        console.log(`📡 External Fetch: ${country} | ${category || 'all'} | ${language}`);

        const response = await axios.get("https://newsdata.io/api/1/latest", { params });

        // If API returns an error status in the body (common with NewsData)
        if (response.data.status === "error") {
            return {
                success: false,
                errorType: response.data.results.code, // e.g., 'RateLimitExceeded'
                message: response.data.results.message
            };
        }

        if (response.data.results && response.data.results.length > 0) {
            const operations = response.data.results.map((article) => ({
                updateOne: {
                    filter: { link: article.link },
                    update: {
                        $set: {
                            ...article,
                            pubDate: article.pubDate ? new Date(article.pubDate) : new Date(),
                            fetchedAt: new Date(),
                            status: "active"
                        },
                        $setOnInsert: { createdAt: new Date() }
                    },
                    upsert: true,
                },
            }));

            const result = await newsCollection.bulkWrite(operations, { ordered: false });
            return { success: true, count: response.data.results.length };
        } else {
            return { success: false, message: "No new articles found" };
        }
    } catch (error) {
        // Handle Axios specific errors (like 429 Too Many Requests)
        const apiError = error.response?.data?.results || {};
        console.error("❌ API Fetch Error:", apiError.message || error.message);

        return {
            success: false,
            errorType: apiError.code || "FETCH_ERROR",
            message: apiError.message || error.message
        };
    }
}

app.get("/api/news", async (req, res) => {
    try {
        await connectDB();
        const { category, language, country, startDate, endDate, page = 1, limit = 20 } = req.query;

        let query = { status: "active" };

        if (country) query.country = { $in: [country] };
        if (category) query.category = { $in: [category] };
        if (language) query.language = language;

        if (startDate || endDate) {
            query.pubDate = {};
            if (startDate) query.pubDate.$gte = new Date(startDate);
            if (endDate) query.pubDate.$lte = new Date(endDate);
        }

        const skip = (parseInt(page) - 1) * parseInt(limit);

        const articles = await newsCollection
            .find(query)
            .sort({ pubDate: -1 })
            .skip(skip)
            .limit(parseInt(limit))
            .toArray();

        const total = await newsCollection.countDocuments(query);

        res.json({ success: true, total, results: articles });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

app.post("/api/news/fetch-manual", async (req, res) => {
    const { country, category, language } = req.body;
    const result = await fetchAndStoreNews(country, category, language);

    // If it's a rate limit error, send a 429 status so the frontend stops calling
    if (result.errorType === "RateLimitExceeded") {
        return res.status(429).json(result);
    }

    res.json(result);
});

app.listen(port, () => console.log(`🚀 Server on port ${port}`));
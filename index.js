require('dotenv').config();
const express = require("express");
const cors = require("cors");
const axios = require("axios");
const { MongoClient, ServerApiVersion } = require("mongodb");

const app = express();
const port = process.env.PORT || 4000;

app.use(cors());
app.use(express.json());

const client = new MongoClient(process.env.MONGODB_URI, {
    serverApi: { version: ServerApiVersion.v1, strict: true, deprecationErrors: true }
});

let newsCollection;

async function initDB() {
    try {
        await client.connect();
        const db = client.db("Developer-Look");
        newsCollection = db.collection("news");
        await newsCollection.createIndex({ pubDate: -1 });
        await newsCollection.createIndex({ link: 1 }, { unique: true });
        console.log("Connected to MongoDB");
    } catch (error) {
        console.error(" Error:", error.message);
    }
}

const getCountryFullName = (code) => {
    const countries = { "us": "united states of america", "in": "india", "gb": "united kingdom", "ca": "canada", "au": "australia" };
    return countries[code?.toLowerCase()] || code;
};



app.get("/api/news", async (req, res) => {
    try {
        const { category, language, country, startDate, endDate, page = 1, limit = 12 } = req.query;

        const pageNum = parseInt(page);
        const limitNum = parseInt(limit);
        const skip = (pageNum - 1) * limitNum;

     
        let pipeline = [
            { $match: { status: "active" } }
        ];

    
        if (country) {
            const fullName = getCountryFullName(country);
            pipeline[0].$match.country = { $in: [new RegExp(fullName, "i")] };
        }
        if (category) pipeline[0].$match.category = { $in: [category] };

        if (startDate || endDate) {
            let dateQuery = {};
            if (startDate) dateQuery.$gte = new Date(startDate);
            if (endDate) dateQuery.$lte = new Date(endDate);
            pipeline[0].$match.pubDate = dateQuery;
        }

     
        pipeline.push({
            $facet: {
                metadata: [{ $count: "total" }],
                data: [
                    { $sort: { pubDate: -1 } },
                    { $skip: skip },
                    { $limit: limitNum }
                ]
            }
        });

        const result = await newsCollection.aggregate(pipeline).toArray();

        const articles = result[0].data;
        const total = result[0].metadata[0]?.total || 0;

        res.send({
            success: true,
            total,
            page: pageNum,
            totalPages: Math.ceil(total / limitNum),
            results: articles
        });
    } catch (error) {
        res.status(500).send({ success: false, error: error.message });
    }
});



async function autoUpdateNews() {
    console.log("Checking for news update...");
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);


    const oldData = await newsCollection.aggregate([
        { $match: { fetchedAt: { $lt: oneHourAgo } } },
        { $limit: 1 }
    ]).toArray();

    if (oldData.length > 0 || (await newsCollection.countDocuments()) === 0) {
        console.log(" Fetching fresh news...");
      
    }
}

app.post("/api/news/fetch-manual", async (req, res) => {
    
    res.send({ success: true, message: "Manual sync triggered" });
});

initDB().then(() => {
    app.listen(port, () => console.log(`🚀 Server on port ${port}`));

    
    setInterval(autoUpdateNews, 60 * 60 * 1000);
});
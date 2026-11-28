
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const fs = require("fs");
const path = require("path");

const app = express();
const ACTIVITY_FILE = path.join(__dirname, "activity.json");

const API_URL = "https://api.flagsmith.com/api/v1";
const VERSION_API_URL = "https://api.flagsmith.com/api/v1";

app.use(cors({ origin: "http://localhost:5173" }));
app.use(express.json());

// ------------------------------------
// ENVIRONMENT CONFIGURATION
// ------------------------------------

function getEnvironmentKey(environment = "development") {
  if (environment === "production") {
    return process.env.PRODUCTION_FLAGSMITH_ENVIRONMENT_KEY;
  }

  if (environment === "development") {
    return process.env.FLAGSMITH_ENVIRONMENT_KEY;
  }

  return null;
}

function getSelectedEnvironment(req) {
  const environment = req.query.environment || "development";

  if (!["development", "production"].includes(environment)) {
    return null;
  }

  return environment;
}

// ------------------------------------
// ACTIVITY LOG STORAGE
// ------------------------------------

async function readActivity() {
  try {
    const content = await fs.promises.readFile(
      ACTIVITY_FILE,
      "utf8"
    );
    return JSON.parse(content);
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

async function saveActivity(activity) {
  await fs.promises.writeFile(
    ACTIVITY_FILE,
    JSON.stringify(activity, null, 2),
    "utf8"
  );
}

// ------------------------------------
// FLAGSMITH API HELPERS
// ------------------------------------

const getHeaders = () => ({
  Authorization: `Api-Key ${process.env.FLAGSMITH_API_TOKEN}`,
  "Content-Type": "application/json",
});

async function makeRequest(url, options = {}) {
  const method = options.method || "GET";

  console.log(`Flagsmith request: ${method} ${url}`);

  const response = await fetch(url, {
    ...options,
    headers: {
      ...getHeaders(),
      ...options.headers,
    },
  });

  const text = await response.text();
  let data = null;

  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  if (!response.ok) {
    console.error("Flagsmith API error:", {
      method,
      url,
      status: response.status,
      details: data,
    });

    const error = new Error("Flagsmith API request failed");
    error.status = response.status;
    error.details = data;
    error.requestUrl = url;
    error.requestMethod = method;

    throw error;
  }

  return data;
}

async function flagsmithRequest(path, options = {}) {
  return makeRequest(`${API_URL}${path}`, options);
}

async function versionRequest(path, options = {}) {
  return makeRequest(`${VERSION_API_URL}${path}`, options);
}

function getResults(data) {
  return Array.isArray(data) ? data : data?.results || [];
}

// ------------------------------------
// HEALTH CHECK
// ------------------------------------

app.get("/api/health", (req, res) => {
  res.json({
    status: "online",
    project: "FlagPilot Backend",
    flagsmithTokenConfigured: Boolean(
      process.env.FLAGSMITH_API_TOKEN
    ),
    developmentConfigured: Boolean(
      process.env.FLAGSMITH_ENVIRONMENT_KEY
    ),
    productionConfigured: Boolean(
      process.env.PRODUCTION_FLAGSMITH_ENVIRONMENT_KEY
    ),
  });
});

// ------------------------------------
// GET FEATURES FOR SELECTED ENVIRONMENT
// ------------------------------------

app.get("/api/features", async (req, res) => {
  try {
    const selectedEnvironment = getSelectedEnvironment(req);

    if (!selectedEnvironment) {
      return res.status(400).json({
        error: "Invalid environment. Use development or production.",
      });
    }

    const key = getEnvironmentKey(selectedEnvironment);

    if (!key) {
      return res.status(400).json({
        error: `${selectedEnvironment} environment key is missing`,
      });
    }

    const environment = await flagsmithRequest(
      `/environments/${encodeURIComponent(key)}/`
    );

    const projectId =
      typeof environment.project === "object"
        ? environment.project.id
        : environment.project;

    const [statesData, featuresData] = await Promise.all([
      flagsmithRequest(
        `/environments/${encodeURIComponent(key)}/featurestates/`
      ),
      flagsmithRequest(`/projects/${projectId}/features/`),
    ]);

    const states = getResults(statesData);
    const definitions = getResults(featuresData);

    const featureMap = new Map(
      definitions.map((feature) => [
        feature.id,
        feature.name,
      ])
    );

    const features = states.map((state) => ({
      id: state.id,
      featureId: state.feature,
      name:
        featureMap.get(state.feature) ||
        `Feature ${state.feature}`,
      enabled: state.enabled,
      value: state.feature_state_value,
    }));

    res.json({
      success: true,
      environment: selectedEnvironment,
      environmentId: environment.id,
      count: features.length,
      features,
    });
  } catch (error) {
    console.error(
      "Feature fetch error:",
      error.status,
      error.details || error.message
    );

    res.status(error.status || 500).json({
      error: "Could not fetch Flagsmith features",
      details: error.details || error.message,
    });
  }
});

// ------------------------------------
// UPDATE FEATURE IN SELECTED ENVIRONMENT
// ------------------------------------

app.patch("/api/features/:id", async (req, res) => {
  try {
    const selectedEnvironment = getSelectedEnvironment(req);
    const { enabled } = req.body;
    const { id } = req.params;

    if (
      !selectedEnvironment ||
      !/^\d+$/.test(id) ||
      typeof enabled !== "boolean"
    ) {
      return res.status(400).json({
        error: "Invalid environment, feature ID or enabled value",
      });
    }

    const key = getEnvironmentKey(selectedEnvironment);

    if (!key) {
      return res.status(400).json({
        error: `${selectedEnvironment} environment key is missing`,
      });
    }

    // 1. Get environment and its numeric ID
    const environment = await flagsmithRequest(
      `/environments/${encodeURIComponent(key)}/`
    );

    const environmentId = environment.id;

    // 2. Find the feature state in this environment
    const statesData = await flagsmithRequest(
      `/environments/${encodeURIComponent(key)}/featurestates/`
    );

    const states = getResults(statesData);

    const currentState = states.find(
      (item) => String(item.id) === id
    );

    if (!currentState) {
      return res.status(404).json({
        error: "Feature state not found in selected environment",
      });
    }

    const featureId = currentState.feature;

    // 3. Create a new feature version
    const version = await versionRequest(
      `/environments/${environmentId}/features/${featureId}/versions/`,
      {
        method: "POST",
        body: JSON.stringify({
          description: `Updated through FlagPilot (${selectedEnvironment})`,
        }),
      }
    );

    const versionId = version.id || version.uuid || version.pk;

    if (!versionId) {
      throw new Error(
        "Version was created but no version ID was returned"
      );
    }

    // 4. Get feature states inside the new version
    const versionStatesData = await versionRequest(
      `/environments/${environmentId}/features/${featureId}/versions/${versionId}/featurestates/`
    );

    const versionStates = getResults(versionStatesData);

    const defaultState = versionStates.find(
      (item) =>
        item.feature_segment == null &&
        item.identity == null
    );

    if (!defaultState) {
      throw new Error(
        "Could not find the default feature state in the new version"
      );
    }

    // 5. Update the default state in the draft version
    await versionRequest(
      `/environments/${environmentId}/features/${featureId}/versions/${versionId}/featurestates/${defaultState.id}/`,
      {
        method: "PUT",
        body: JSON.stringify({
          enabled,
          feature_state_value: defaultState.feature_state_value,
        }),
      }
    );

    // 6. Publish the version
    await versionRequest(
      `/environments/${environmentId}/features/${featureId}/versions/${versionId}/publish/`,
      {
        method: "POST",
        body: JSON.stringify({}),
      }
    );

    res.json({
      success: true,
      message: "Feature version published successfully",
      environment: selectedEnvironment,
      featureId,
      versionId,
      enabled,
    });
  } catch (error) {
    console.error("Feature update failed:", {
      status: error.status,
      method: error.requestMethod,
      url: error.requestUrl,
      details: error.details || error.message,
    });

    res.status(error.status || 500).json({
      error: "Could not update feature",
      details: error.details || error.message,
    });
  }
});

// ------------------------------------
// GET SAVED ACTIVITY HISTORY
// ------------------------------------

app.get("/api/activity", async (req, res) => {
  try {
    const activity = await readActivity();

    res.json({
      success: true,
      activity,
    });
  } catch (error) {
    console.error("Activity loading error:", error);

    res.status(500).json({
      error: "Could not load activity history",
    });
  }
});

// ------------------------------------
// SAVE ACTIVITY EVENT
// ------------------------------------

app.post("/api/activity", async (req, res) => {
  try {
    const {
      featureName,
      oldStatus,
      newStatus,
      environment = "development",
    } = req.body;

    if (
      typeof featureName !== "string" ||
      !featureName.trim() ||
      !["Enabled", "Disabled"].includes(oldStatus) ||
      !["Enabled", "Disabled"].includes(newStatus) ||
      oldStatus === newStatus ||
      !["development", "production"].includes(environment)
    ) {
      return res.status(400).json({
        error: "Invalid activity information",
      });
    }

    const activity = await readActivity();

    const newActivity = {
      id: Date.now(),
      featureName: featureName.trim(),
      oldStatus,
      newStatus,
      environment,
      time: new Date().toISOString(),
    };

    activity.unshift(newActivity);

    const updatedActivity = activity.slice(0, 100);

    await saveActivity(updatedActivity);

    res.json({
      success: true,
      activity: newActivity,
    });
  } catch (error) {
    console.error("Activity saving error:", error);

    res.status(500).json({
      error: "Could not save activity",
    });
  }
});

// ------------------------------------
// START BACKEND
// ------------------------------------

app.listen(process.env.PORT || 5000, () => {
  console.log("FlagPilot backend running on port 5000");
});

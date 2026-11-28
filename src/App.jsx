
import { useCallback, useEffect, useMemo, useState } from "react";
import "./App.css";

const API_URL = "http://localhost:5000/api";

function App() {
  const [features, setFeatures] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [showCreateInfo, setShowCreateInfo] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [togglingIds, setTogglingIds] = useState([]);
  const [activityLog, setActivityLog] = useState([]);
  const [environment, setEnvironment] = useState("development");
    // Environment comparison
  const [comparison, setComparison] = useState(null);
  const [comparisonLoading, setComparisonLoading] = useState(false);
  const [comparisonError, setComparisonError] = useState("");

  const isProduction = environment === "production";

  // ------------------------------------
  // ACTIVITY HISTORY
  // ------------------------------------

  const loadActivity = useCallback(async () => {
    try {
      const response = await fetch(`${API_URL}/activity`);
      const data = await response.json();

      if (!response.ok) {
        throw new Error("Activity history unavailable");
      }

      setActivityLog(data.activity || []);
    } catch (err) {
      console.error("Activity loading error:", err);
    }
  }, []);

  // ------------------------------------
  // LOAD SELECTED ENVIRONMENT FEATURES
  // ------------------------------------

  const loadFeatures = useCallback(async (showLoader = false) => {
    if (showLoader) setLoading(true);

    try {
      const response = await fetch(
        `${API_URL}/features?environment=${environment}`
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.details?.detail ||
          data.error ||
          "Unable to fetch features"
        );
      }

      setFeatures(data.features || []);
      setLastUpdated(new Date());
      setError("");
    } catch (err) {
      console.error("Feature loading error:", err);
      setFeatures([]);
      setError(
        err.message || "Unable to connect to FlagPilot backend."
      );
    } finally {
      setLoading(false);
    }
  }, [environment]);

  // Refresh when environment changes
  useEffect(() => {
    loadFeatures(true);

    const interval = setInterval(() => {
      loadFeatures(false);
    }, 30000);

    return () => clearInterval(interval);
  }, [loadFeatures]);

  useEffect(() => {
    loadActivity();
  }, [loadActivity]);

  // ------------------------------------
  // SWITCH ENVIRONMENTS
  // ------------------------------------

  const changeEnvironment = (nextEnvironment) => {
    if (nextEnvironment === environment) return;

    setEnvironment(nextEnvironment);
    setSearch("");
    setFilter("all");
    setNotice("");
    setError("");
  };

  // ------------------------------------
  // TOGGLE FEATURE
  // ------------------------------------

  const toggleFeature = async (feature) => {
    if (togglingIds.includes(feature.id)) return;

    const nextEnabled = !feature.enabled;

    // Extra protection for Production changes
    if (isProduction) {
      const confirmed = window.confirm(
        `PRODUCTION CHANGE\n\nYou are about to ${
          nextEnabled ? "ENABLE" : "DISABLE"
        } "${feature.name}" in the PRODUCTION environment.\n\nThis change will be published to your live environment.\n\nAre you sure you want to continue?`
      );

      if (!confirmed) return;
    }

    setTogglingIds((previous) => [...previous, feature.id]);
    setNotice("");

    try {
      const response = await fetch(
        `${API_URL}/features/${feature.id}?environment=${environment}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            enabled: nextEnabled,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.details?.detail ||
          data.details?.message ||
          data.error ||
          "Feature update failed"
        );
      }

      const oldStatus = feature.enabled ? "Enabled" : "Disabled";
      const newStatus = nextEnabled ? "Enabled" : "Disabled";

      setNotice(
        `${feature.name} successfully ${newStatus.toLowerCase()} in ${
          isProduction ? "Production" : "Development"
        }!`
      );

      // Save environment-specific activity
      const activityResponse = await fetch(
        `${API_URL}/activity`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            featureName: feature.name,
            oldStatus,
            newStatus,
            environment,
          }),
        }
      );

      if (!activityResponse.ok) {
        console.error("Could not save activity history");
      }

      await loadActivity();
      await loadFeatures(false);
    } catch (err) {
      console.error("Toggle error:", err);
      setNotice(`Update failed: ${err.message}`);
    } finally {
      setTogglingIds((previous) =>
        previous.filter((id) => id !== feature.id)
      );
    }
  };
    // ------------------------------------
  // ENVIRONMENT COMPARISON
  // ------------------------------------

  const compareEnvironments = useCallback(async () => {
    setComparisonLoading(true);
    setComparisonError("");

    try {
      const [developmentResponse, productionResponse] =
        await Promise.all([
          fetch(`${API_URL}/features?environment=development`),
          fetch(`${API_URL}/features?environment=production`),
        ]);

      const [developmentData, productionData] =
        await Promise.all([
          developmentResponse.json(),
          productionResponse.json(),
        ]);

      if (!developmentResponse.ok) {
        throw new Error(
          developmentData.error ||
          "Could not load Development features"
        );
      }

      if (!productionResponse.ok) {
        throw new Error(
          productionData.error ||
          "Could not load Production features"
        );
      }

      setComparison({
        development: developmentData.features || [],
        production: productionData.features || [],
      });
    } catch (err) {
      console.error("Environment comparison error:", err);
      setComparisonError(
        err.message || "Unable to compare environments."
      );
      setComparison(null);
    } finally {
      setComparisonLoading(false);
    }
  }, []);

  const comparisonRows = useMemo(() => {
    if (!comparison) return [];

    const developmentMap = new Map(
      comparison.development.map((feature) => [
        feature.name.trim().toLowerCase(),
        feature,
      ])
    );

    const productionMap = new Map(
      comparison.production.map((feature) => [
        feature.name.trim().toLowerCase(),
        feature,
      ])
    );

    const allNames = new Set([
      ...developmentMap.keys(),
      ...productionMap.keys(),
    ]);

    return Array.from(allNames).map((name) => {
      const developmentFeature = developmentMap.get(name);
      const productionFeature = productionMap.get(name);

      let result;
      let resultClass;

      if (!developmentFeature) {
        result = "Only in Production";
        resultClass = "comparison-missing";
      } else if (!productionFeature) {
        result = "Only in Development";
        resultClass = "comparison-missing";
      } else if (
        developmentFeature.enabled !== productionFeature.enabled
      ) {
        result = "Different";
        resultClass = "comparison-different";
      } else {
        result = "Matched";
        resultClass = "comparison-matched";
      }

      return {
        name,
        development: developmentFeature,
        production: productionFeature,
        result,
        resultClass,
      };
    });
  }, [comparison]);

  const comparisonDifferenceCount = comparisonRows.filter(
    (row) => row.result !== "Matched"
  ).length;
    // ------------------------------------
  // PRODUCTION READINESS CHECK
  // ------------------------------------

  const readiness = useMemo(() => {
    if (!comparison) return null;

    const pending = comparisonRows.filter(
      (row) =>
        row.development?.enabled &&
        row.production &&
        !row.production.enabled
    );

    const live = comparisonRows.filter(
      (row) =>
        row.development?.enabled &&
        row.production?.enabled
    );

    const inactive = comparisonRows.filter(
      (row) =>
        row.development &&
        row.production &&
        !row.development.enabled &&
        !row.production.enabled
    );

    const warnings = comparisonRows.filter(
      (row) => !row.development || !row.production
    );

    return { pending, live, inactive, warnings };
  }, [comparison, comparisonRows]);

  // ------------------------------------
  // ANALYTICS
  // ------------------------------------

  const activeCount = features.filter(
    (feature) => feature.enabled
  ).length;

  const disabledCount = features.length - activeCount;

  const enabledPercentage =
    features.length > 0
      ? Math.round((activeCount / features.length) * 100)
      : 0;

  const filteredFeatures = useMemo(() => {
    return features.filter((feature) => {
      const matchesSearch = feature.name
        .toLowerCase()
        .includes(search.toLowerCase());

      const matchesFilter =
        filter === "all" ||
        (filter === "enabled" && feature.enabled) ||
        (filter === "disabled" && !feature.enabled);

      return matchesSearch && matchesFilter;
    });
  }, [features, search, filter]);

  const formatValue = (value) => {
    if (value === null || value === undefined) {
      return "No remote value";
    }

    if (typeof value === "object") {
      return JSON.stringify(value);
    }

    return String(value);
  };

  const formatTime = () => {
    if (!lastUpdated) return "Waiting for first sync";

    return lastUpdated.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  };

  const environmentLabel = isProduction
    ? "Production"
    : "Development";

  // ------------------------------------
  // DASHBOARD UI
  // ------------------------------------

  return (
    <div className="dashboard">

      {/* TOP NAVIGATION */}
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand-icon">F</div>

          <div className="brand-details">
            <strong>FlagPilot Labs</strong>
            <span> / </span>
            <strong className="project-name">FlagPilot</strong>
          </div>
        </div>

        <div className="topbar-right">
          <div className="top-status">
            <span className="status-dot"></span>
            {error ? "Offline" : "Connected"}
          </div>

          <button
            className="top-button"
            onClick={() => setShowCreateInfo(true)}
          >
            + Create Feature
          </button>

          <div className="avatar">FP</div>
        </div>
      </header>

      {/* PROJECT TABS */}
      <nav className="project-tabs">
        <span className="project-tab">Overview</span>
        <span className="project-tab active-tab">Environments</span>
        <span className="project-tab">Segments</span>
        <span className="project-tab">Lifecycle</span>
        <span className="project-tab">Audit Log</span>
        <span className="project-tab">Integrations</span>
        <span className="project-tab">Project Settings</span>
      </nav>

      <div className="workspace">

        {/* SIDEBAR */}
        <aside className="sidebar">
          <div className="environment-select">
            <span className="environment-label">ENVIRONMENT</span>

            <select
              className="environment-dropdown"
              value={environment}
              onChange={(event) =>
                changeEnvironment(event.target.value)
              }
              aria-label="Select environment"
            >
              <option value="development">Development</option>
              <option value="production">Production</option>
            </select>
          </div>

          <p className="sidebar-heading">MANAGE</p>

          <div className="side-link selected">
            <span>◈</span> Features
          </div>

          <div className="side-link">
            <span>◉</span> Experiments
          </div>

          <div className="side-link">
            <span>▥</span> Metrics
          </div>

          <div className="side-link">
            <span>◷</span> Scheduling
          </div>

          <div className="side-link">
            <span>⇄</span> Identities
          </div>

          <div className="side-link">
            <span>⌘</span> SDK Keys
          </div>

          <div className="side-link">
            <span>⚙</span> Environment Settings
          </div>

          <div className="sidebar-footer">
            <div className="footer-logo">F</div>
            <div>
              <strong>FlagPilot</strong>
              <span>Version 2.0.0</span>
            </div>
          </div>
        </aside>

        {/* MAIN CONTENT */}
        <main className="content">

          <div className="page-heading">
            <div>
              <div className="breadcrumb">
                Workspace <span>/</span> Environments <span>/</span>{" "}
                {environmentLabel}
              </div>

              <h1>Feature Management</h1>

              <p className="page-description">
                Monitor and manage your remote feature flags in one place.
              </p>
            </div>

            <div className="environment-badge">
              <span className="environment-dot"></span>
              {environmentLabel}
              <span className="chevron">⌄</span>
            </div>
          </div>

          {/* PRODUCTION WARNING */}
          {isProduction && (
            <div
              className="feature-notice"
              style={{
                border: "1px solid #e0a43b",
                background: "rgba(224,164,59,0.10)",
                color: "#f3c66b",
                padding: "14px 18px",
                marginBottom: "20px",
              }}
            >
              <strong>Production environment:</strong>{" "}
              Changes here affect your live environment. Every toggle
              requires confirmation.
            </div>
          )}

          {/* SUMMARY */}
          <section className="summary-section">
            <div className="summary-heading">
              <div>
                <h2>Workspace overview</h2>
                <p>
                  Your {environmentLabel} feature flags at a glance.
                </p>
              </div>

              <span className="live-label">
                <span className="status-dot"></span>
                LIVE DATA
              </span>
            </div>

            <div className="stats-grid">

              <div className="stat-card">
                <div className="stat-top">
                  <span>Total features</span>
                  <span className="stat-icon purple-icon">◈</span>
                </div>
                <h2>{loading ? "..." : features.length}</h2>
                <p>Connected feature flags</p>
              </div>

              <div className="stat-card">
                <div className="stat-top">
                  <span>Features enabled</span>
                  <span className="stat-icon green-icon">✓</span>
                </div>
                <h2>{loading ? "..." : activeCount}</h2>
                <p>Currently active</p>
              </div>

              <div className="stat-card">
                <div className="stat-top">
                  <span>Features disabled</span>
                  <span className="stat-icon orange-icon">◌</span>
                </div>
                <h2>{loading ? "..." : disabledCount}</h2>
                <p>Currently inactive</p>
              </div>

              <div className="stat-card">
                <div className="stat-top">
                  <span>Connection</span>
                  <span className="stat-icon blue-icon">⌁</span>
                </div>
                <h2 className={`connection-text ${error ? "offline-text" : ""}`}>
                  {loading ? "..." : error ? "Offline" : "Live"}
                </h2>
                <p>
                  {error
                    ? "Connection issue"
                    : `Flagsmith ${environmentLabel}`}
                </p>
              </div>

            </div>
          </section>

          {/* FEATURES */}
          <section className="features-section">

            <div className="features-heading">
              <div>
                <h2>Features</h2>
                <p>
                  View and monitor your feature flags and remote configuration.
                </p>
              </div>

              <button
                className="create-button"
                onClick={() => setShowCreateInfo(true)}
              >
                + Create Feature
              </button>
            </div>

            {notice && (
              <div className="feature-notice" role="status">
                {notice}
                <button onClick={() => setNotice("")}>×</button>
              </div>
            )}

            {/* TOOLBAR */}
            <div className="table-toolbar">
              <div className="search-box">
                <span>⌕</span>
                <input
                  type="text"
                  placeholder="Search feature flags..."
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>

              <div className="filter-buttons">
                <button
                  className={filter === "all" ? "filter-active" : ""}
                  onClick={() => setFilter("all")}
                >
                  All
                </button>

                <button
                  className={filter === "enabled" ? "filter-active" : ""}
                  onClick={() => setFilter("enabled")}
                >
                  Enabled
                </button>

                <button
                  className={filter === "disabled" ? "filter-active" : ""}
                  onClick={() => setFilter("disabled")}
                >
                  Disabled
                </button>
              </div>
            </div>

            {/* TABLE */}
            <div className="table-container">

              <div className="table-header">
                <span>FEATURE NAME</span>
                <span>REMOTE VALUE</span>
                <span>STATUS / CONTROL</span>
              </div>

              {loading && (
                <div className="table-message">
                  <div className="loader"></div>
                  Loading your feature flags...
                </div>
              )}

              {error && (
                <div className="table-message error-text">
                  {error}
                  <button
                    className="retry-button"
                    onClick={() => loadFeatures(true)}
                  >
                    Retry
                  </button>
                </div>
              )}

              {!loading && !error && filteredFeatures.length === 0 && (
                <div className="table-message">
                  No feature flags found. Try another search or filter.
                </div>
              )}

              {!loading && !error && filteredFeatures.map((feature) => {
                const isToggling = togglingIds.includes(feature.id);

                return (
                  <div className="table-row" key={feature.id}>

                    <div className="feature-name-cell">
                      <div className="feature-symbol">⚑</div>
                      <div>
                        <strong>{feature.name}</strong>
                        <span>Feature flag</span>
                      </div>
                    </div>

                    <div className="feature-value">
                      {formatValue(feature.value)}
                    </div>

                    <div className="feature-status">
                      <span
                        className={`status-pill ${
                          feature.enabled
                            ? "pill-enabled"
                            : "pill-disabled"
                        }`}
                      >
                        <span className="status-dot"></span>
                        {feature.enabled ? "Enabled" : "Disabled"}
                      </span>

                      <button
                        type="button"
                        className={`toggle-switch ${
                          feature.enabled ? "toggle-on" : "toggle-off"
                        }`}
                        onClick={() => toggleFeature(feature)}
                        disabled={isToggling}
                        aria-label={`${
                          feature.enabled ? "Disable" : "Enable"
                        } ${feature.name}`}
                        aria-pressed={feature.enabled}
                        title={`Turn ${feature.enabled ? "off" : "on"}`}
                      >
                        <span className="toggle-knob"></span>
                      </button>

                      {isToggling && (
                        <span className="toggle-loading">Updating...</span>
                      )}
                    </div>

                  </div>
                );
              })}

              <div className="table-footer">
                <span>
                  Showing {filteredFeatures.length} of {features.length} features
                </span>

                <span className="sync-time">
                  Last synced: {formatTime()}
                </span>
              </div>

            </div>
          </section>
                    {/* ENVIRONMENT COMPARISON */}
          <section className="comparison-section">
            <div className="comparison-heading">
              <div>
                <h2>Environment Comparison</h2>
                <p>
                  Compare Development and Production feature flag states.
                </p>
              </div>

              <button
                className="create-button"
                onClick={compareEnvironments}
                disabled={comparisonLoading}
              >
                {comparisonLoading
                  ? "Comparing..."
                  : "⇄ Compare Environments"}
              </button>
            </div>

            {comparisonError && (
              <div className="feature-notice error-text">
                {comparisonError}
                <button onClick={() => setComparisonError("")}>
                  ×
                </button>
              </div>
            )}

            {comparisonLoading && (
              <div className="comparison-container">
                <div className="comparison-empty">
                  <div className="loader"></div>
                  Fetching both environments...
                </div>
              </div>
            )}

            {!comparisonLoading && comparison && (
              <>
                <div className="comparison-heading">
                  <p>
                    {comparisonDifferenceCount === 0
                      ? "All feature flags match across both environments."
                      : `${comparisonDifferenceCount} difference(s) detected between environments.`}
                  </p>

                  <span className="comparison-count">
                    {comparisonRows.length} flags compared
                  </span>
                </div>

                <div className="comparison-container">
                  <div className="comparison-header">
                    <span>FEATURE NAME</span>
                    <span>DEVELOPMENT</span>
                    <span>PRODUCTION</span>
                    <span>RESULT</span>
                  </div>

                  {comparisonRows.length === 0 ? (
                    <div className="comparison-empty">
                      No feature flags found in either environment.
                    </div>
                  ) : (
                    comparisonRows.map((row) => (
                      <div
                        className="comparison-row"
                        key={row.name}
                      >
                        <span className="comparison-feature">
                          {row.name}
                        </span>

                        <span className="comparison-status">
                          {row.development
                            ? row.development.enabled
                              ? "✓ Enabled"
                              : "− Disabled"
                            : "Not found"}
                        </span>

                        <span className="comparison-status">
                          {row.production
                            ? row.production.enabled
                              ? "✓ Enabled"
                              : "− Disabled"
                            : "Not found"}
                        </span>

                        <span
                          className={`comparison-result ${row.resultClass}`}
                        >
                          {row.result}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}

            {!comparisonLoading && !comparison && !comparisonError && (
              <div className="comparison-container">
                <div className="comparison-empty">
                  <span>⇄</span>
                  <p>
                    Click Compare Environments to check for differences
                    between Development and Production.
                  </p>
                </div>
              </div>
            )}
          </section>
                    {/* PRODUCTION READINESS */}
          {readiness && (
            <section className="readiness-section">
              <div className="readiness-heading">
                <div>
                  <h2>Production Readiness</h2>
                  <p>
                    Review Development changes before enabling them in Production.
                  </p>
                </div>

                <span className="readiness-label">
                  READ-ONLY CHECK
                </span>
              </div>

              <div className="readiness-summary">
                <div className="readiness-card pending-card">
                  <span>Pending releases</span>
                  <strong>{readiness.pending.length}</strong>
                  <p>Enabled in Development, disabled in Production</p>
                </div>

                <div className="readiness-card live-card">
                  <span>Already live</span>
                  <strong>{readiness.live.length}</strong>
                  <p>Enabled in both environments</p>
                </div>

                <div className="readiness-card inactive-card">
                  <span>Inactive</span>
                  <strong>{readiness.inactive.length}</strong>
                  <p>Disabled in both environments</p>
                </div>

                <div className="readiness-card warning-card">
                  <span>Configuration warnings</span>
                  <strong>{readiness.warnings.length}</strong>
                  <p>Flags missing from one environment</p>
                </div>
              </div>

              <div className="readiness-details">
                <h3>Release review</h3>

                {readiness.pending.length > 0 ? (
                  readiness.pending.map((row) => (
                    <div className="readiness-item" key={row.name}>
                      <div>
                        <strong>{row.name}</strong>
                        <p>Ready for manual release review</p>
                      </div>
                      <span className="comparison-result comparison-different">
                        Pending
                      </span>
                    </div>
                  ))
                ) : (
                  <div className="comparison-empty">
                    No pending releases detected.
                  </div>
                )}

                {readiness.warnings.length > 0 && (
                  <div className="readiness-warning">
                    <strong>Configuration warnings</strong>
                    {readiness.warnings.map((row) => (
                      <p key={row.name}>
                        {row.name}: {row.result}
                      </p>
                    ))}
                  </div>
                )}
              </div>

              <p className="readiness-note">
                This check is advisory only. FlagPilot does not publish
                or modify Production flags automatically.
              </p>
            </section>
          )}

          {/* FEATURE ANALYTICS */}
          <section className="analytics-section">
            <div className="analytics-heading">
              <div>
                <h2>Feature Analytics</h2>
                <p>
                  Understand your {environmentLabel} feature flag distribution.
                </p>
              </div>
              <span className="analytics-live">LIVE INSIGHTS</span>
            </div>

            <div className="analytics-grid">

              <div className="analytics-card adoption-card">
                <span className="analytics-label">FEATURE ADOPTION</span>

                <div className="adoption-content">
                  <div
                    className="adoption-ring"
                    style={{
                      background: `conic-gradient(#8b5cf6 ${
                        enabledPercentage * 3.6
                      }deg, #303044 0deg)`,
                    }}
                  >
                    <div className="adoption-inner">
                      <strong>
                        {loading ? "..." : `${enabledPercentage}%`}
                      </strong>
                      <span>Enabled</span>
                    </div>
                  </div>

                  <div className="adoption-info">
                    <strong>{activeCount} / {features.length}</strong>
                    <span>Features currently enabled</span>
                  </div>
                </div>
              </div>

              <div className="analytics-card distribution-card">
                <span className="analytics-label">STATUS DISTRIBUTION</span>

                <div className="distribution-numbers">
                  <div>
                    <strong className="enabled-number">{activeCount}</strong>
                    <span>Enabled</span>
                  </div>

                  <div>
                    <strong className="disabled-number">{disabledCount}</strong>
                    <span>Disabled</span>
                  </div>
                </div>

                <div className="distribution-bar">
                  <div
                    className="distribution-enabled"
                    style={{ width: `${enabledPercentage}%` }}
                  ></div>
                  <div
                    className="distribution-disabled"
                    style={{ width: `${100 - enabledPercentage}%` }}
                  ></div>
                </div>

                <p className="distribution-caption">
                  {features.length} total connected feature flags
                </p>
              </div>

              <div className="analytics-card activity-stat-card">
                <span className="analytics-label">RECENT CHANGES</span>

                <div className="activity-stat-number">
                  {
                    activityLog.filter(
                      (activity) =>
                        (activity.environment || "development") === environment
                    ).length
                  }
                </div>

                <p>Recorded changes in this environment</p>

                <span className="activity-stat-icon">↗</span>
              </div>

            </div>
          </section>

          {/* ACTIVITY LOG */}
          <section className="activity-section">
            <div className="activity-heading">
              <div>
                <h2>Recent Activity</h2>
                <p>Track your latest feature flag changes.</p>
              </div>
              <span className="activity-count">
                {activityLog.filter(
                  (activity) =>
                    (activity.environment || "development") === environment
                ).length} events
              </span>
            </div>

            <div className="activity-container">
              {activityLog.filter(
                (activity) =>
                  (activity.environment || "development") === environment
              ).length === 0 ? (
                <div className="activity-empty">
                  <span>◷</span>
                  <strong>No activity yet</strong>
                  <p>
                    Changes made in {environmentLabel} will appear here.
                  </p>
                </div>
              ) : (
                activityLog
                  .filter(
                    (activity) =>
                      (activity.environment || "development") === environment
                  )
                  .map((activity) => (
                    <div className="activity-item" key={activity.id}>
                      <div
                        className={`activity-icon ${
                          activity.newStatus === "Enabled"
                            ? "activity-enabled"
                            : "activity-disabled"
                        }`}
                      >
                        {activity.newStatus === "Enabled" ? "✓" : "−"}
                      </div>

                      <div className="activity-details">
                        <strong>{activity.featureName}</strong>
                        <p>
                          {activity.oldStatus} → {activity.newStatus}
                          {" · "}
                          {activity.environment || "development"}
                        </p>
                      </div>

                      <span className="activity-time">
                        {new Date(activity.time).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                          second: "2-digit",
                        })}
                      </span>
                    </div>
                  ))
              )}
            </div>
          </section>

          {/* DEVELOPER QUICK START */}
          <section className="developer-section">
            <div className="developer-heading">
              <div>
                <h2>Developer quick start</h2>
                <p>Get started with feature flags in your application.</p>
              </div>
              <span className="code-icon">{"</>"}</span>
            </div>

            <div className="developer-cards">
              <div className="developer-card">
                <span>01</span>
                <div>
                  <strong>Install the SDK</strong>
                  <p>Add Flagsmith to your application.</p>
                </div>
                <span className="developer-arrow">→</span>
              </div>

              <div className="developer-card">
                <span>02</span>
                <div>
                  <strong>Initialize your project</strong>
                  <p>Connect your environment key.</p>
                </div>
                <span className="developer-arrow">→</span>
              </div>

              <div className="developer-card">
                <span>03</span>
                <div>
                  <strong>Use feature flags</strong>
                  <p>Control features remotely.</p>
                </div>
                <span className="developer-arrow">→</span>
              </div>
            </div>
          </section>

          <footer className="main-footer">
            <span>FlagPilot Labs © 2026</span>
            <span>Powered by Flagsmith API</span>
          </footer>

        </main>
      </div>

      {/* CREATE FEATURE INFORMATION DIALOG */}
      {showCreateInfo && (
        <div
          className="modal-overlay"
          onClick={() => setShowCreateInfo(false)}
        >
          <div
            className="modal"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              className="modal-close"
              onClick={() => setShowCreateInfo(false)}
            >
              ×
            </button>

            <div className="modal-icon">✦</div>

            <h2>Create a new feature</h2>

            <p>
              New feature flags are currently created through your
              Flagsmith project. Once created in the selected environment,
              FlagPilot will automatically detect them.
            </p>

            <div className="modal-steps">
              <span>01</span>
              Open your Flagsmith project.
              <span>02</span>
              Select {environmentLabel} and create a feature.
              <span>03</span>
              Return here and wait for the next sync.
            </div>

            <button
              className="create-button modal-done"
              onClick={() => setShowCreateInfo(false)}
            >
              Got it
            </button>
          </div>
        </div>
      )}

    </div>
  );
}

export default App;

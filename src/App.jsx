import { useState, useRef, useEffect } from "react";
import "./App.css";

const SAMPLE_SCAMS = [
  {
    label: "Fake IPO Offer",
    text: "URGENT: A big tech company just opened its secret IPO! Send Rs. 25,000 to my personal bank account today and I will fill the IPO for you.",
  },
  {
    label: "Crypto Giveaway",
    text: "Elon Musk is doubling Bitcoin! Send 0.1 BTC to this wallet right now and receive 0.2 BTC back within 10 minutes. Limited time!",
  },
  {
    label: "Phishing / OTP Scam",
    text: "Your bank account is suspended! Click http://bit.ly/verify-now-123 immediately and share your OTP to unlock it.",
  },
];

export default function App() {
  const [theme, setTheme] = useState(() => {
    return localStorage.getItem("scam-verifier-theme") || "dark";
  });
  const [message, setMessage] = useState("");
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const fileInputRef = useRef(null);

  // Translation State (English <-> Nepali)
  const [language, setLanguage] = useState("en");
  const [nepaliResult, setNepaliResult] = useState(null);
  const [translating, setTranslating] = useState(false);

  // Domain Age Checker State
  const [domainInput, setDomainInput] = useState("");
  const [domainLoading, setDomainLoading] = useState(false);
  const [domainResult, setDomainResult] = useState(null);
  const [domainError, setDomainError] = useState("");

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("scam-verifier-theme", theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));
  };

  const processFile = (file) => {
    if (!file || !file.type.startsWith("image/")) {
      setError("Please upload a valid image file (PNG, JPG, WEBP).");
      return;
    }

    setError("");
    const reader = new FileReader();
    reader.onloadend = () => {
      setImageFile({
        name: file.name,
        type: file.type,
        size: (file.size / 1024).toFixed(1) + " KB",
        data: reader.result,
      });
      setImagePreview(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleImageChange = (e) => {
    processFile(e.target.files[0]);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    processFile(e.dataTransfer.files[0]);
  };

  const removeImage = () => {
    setImageFile(null);
    setImagePreview("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleClear = () => {
    setMessage("");
    removeImage();
    setResult(null);
    setError("");
    setLanguage("en");
    setNepaliResult(null);
  };

  const handleVerify = async () => {
    if (!message.trim() && !imageFile) {
      setError("Paste a message or upload a screenshot to run a verification.");
      return;
    }

    setLoading(true);
    setError("");
    setResult(null);
    setLanguage("en");
    setNepaliResult(null);

    try {
      const response = await fetch("http://localhost:5000/api/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          image: imageFile
            ? {
                name: imageFile.name,
                type: imageFile.type,
                data: imageFile.data,
              }
            : null,
        }),
      });

      if (!response.ok) {
        throw new Error("Server error. Make sure your backend is running.");
      }

      const data = await response.json();
      setResult(data);
    } catch (err) {
      setError(
        err.message ||
          "Could not connect to backend. Make sure the server is running on port 5000."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleToggleLanguage = async () => {
    if (language === "ne") {
      setLanguage("en");
      return;
    }

    if (nepaliResult) {
      setLanguage("ne");
      return;
    }

    setTranslating(true);
    setError("");
    try {
      const response = await fetch("http://localhost:5000/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          explanation: result.explanation,
          redFlags: result.redFlags || [],
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Translation failed.");
      }

      setNepaliResult(data);
      setLanguage("ne");
    } catch (err) {
      setError(err.message || "Could not translate result to Nepali.");
    } finally {
      setTranslating(false);
    }
  };

  const handleCheckDomain = async (e) => {
    e.preventDefault();
    if (!domainInput.trim()) {
      setDomainError("Please enter a website domain (e.g., google.com).");
      return;
    }

    setDomainLoading(true);
    setDomainError("");
    setDomainResult(null);

    try {
      const response = await fetch("http://localhost:5000/api/check-domain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domain: domainInput.trim() }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Could not look up that domain.");
      }

      setDomainResult(data);
    } catch (err) {
      setDomainError(
        err.message || "Could not connect to backend on port 5000."
      );
    } finally {
      setDomainLoading(false);
    }
  };

  const handleKeyDown = (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !loading) {
      handleVerify();
    }
  };

  const isSafe = result?.verdict === "SAFE";
  const hasContent = Boolean(message.trim() || imageFile);

  const displayedExplanation =
    language === "ne" && nepaliResult
      ? nepaliResult.explanation
      : result?.explanation;

  const displayedRedFlags =
    language === "ne" && nepaliResult?.redFlags
      ? nepaliResult.redFlags
      : result?.redFlags || [];

  const getDomainTone = (status) => {
    if (status === "ESTABLISHED") return "safe";
    if (status === "NEW") return "danger";
    return "neutral";
  };

  return (
    <div className="app-shell">
      <div className="container">
        {/* Top Bar with Theme Toggle */}
        <div className="top-bar">
          <div className="brand-pill">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              <path d="m9 12 2 2 4-4" />
            </svg>
            <span>Cybersecurity & Digital Safety</span>
          </div>

          <button
            type="button"
            className="theme-toggle"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
            title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
          >
            {theme === "dark" ? (
              <>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="5" />
                  <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
                </svg>
                <span>Light</span>
              </>
            ) : (
              <>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
                <span>Dark</span>
              </>
            )}
          </button>
        </div>

        {/* Header */}
        <header className="header">
          <h1>Scam & Claim Verifier</h1>
          <p className="subtitle">
            Analyze suspicious messages, links, or screenshots in real time to detect phishing, fake offers, and social engineering.
          </p>
        </header>

        {/* Main Workspace Card */}
        <main className="card">
          {/* Quick Demo Bar */}
          <div className="samples-bar">
            <span className="samples-label">Try a sample:</span>
            <div className="samples-list">
              {SAMPLE_SCAMS.map((sample) => (
                <button
                  key={sample.label}
                  type="button"
                  className={`sample-chip ${message === sample.text ? "active" : ""}`}
                  onClick={() => {
                    setMessage(sample.text);
                    setResult(null);
                    setError("");
                    setLanguage("en");
                    setNepaliResult(null);
                  }}
                >
                  {sample.label}
                </button>
              ))}
            </div>
          </div>

          {/* Text Input */}
          <div className="input-group">
            <div className="input-header">
              <label htmlFor="scam-input" className="field-label">
                Message or Link
              </label>
              <span className="char-count">{message.length} chars</span>
            </div>
            <textarea
              id="scam-input"
              className="input-box"
              rows={5}
              placeholder="Paste the suspicious SMS, WhatsApp text, email, or URL here..."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              onKeyDown={handleKeyDown}
            />
          </div>

          {/* Drag & Drop Image Upload */}
          <div className="input-group">
            <span className="field-label">Screenshot / Poster (Optional)</span>
            {!imagePreview ? (
              <div
                className={`dropzone ${isDragging ? "dragging" : ""}`}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === "Enter" && fileInputRef.current?.click()}
              >
                <input
                  ref={fileInputRef}
                  id="image-upload"
                  type="file"
                  accept="image/*"
                  onChange={handleImageChange}
                  className="hidden-input"
                />
                <div className="dropzone-icon">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <rect x="3" y="3" width="18" height="18" rx="2" />
                    <circle cx="8.5" cy="8.5" r="1.5" />
                    <path d="m21 15-5-5L5 21" />
                  </svg>
                </div>
                <div className="dropzone-text">
                  <strong>Click to upload</strong> or drag and drop
                  <span>PNG, JPG, or WEBP screenshot</span>
                </div>
              </div>
            ) : (
              <div className="preview-card">
                <img src={imagePreview} alt="Uploaded preview" className="preview-thumb" />
                <div className="preview-meta">
                  <p className="file-name">{imageFile?.name}</p>
                  <span className="file-size">{imageFile?.size}</span>
                </div>
                <button
                  type="button"
                  className="icon-remove-btn"
                  onClick={removeImage}
                  title="Remove image"
                  aria-label="Remove image"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                  Remove
                </button>
              </div>
            )}
          </div>

          {/* Action Bar */}
          <div className="action-bar">
            <button
              type="button"
              className="clear-btn"
              onClick={handleClear}
              disabled={!hasContent && !result && !error}
            >
              Reset
            </button>

            <button
              type="button"
              className="verify-btn"
              onClick={handleVerify}
              disabled={loading || !hasContent}
            >
              {loading ? (
                <>
                  <span className="spinner" />
                  Analyzing...
                </>
              ) : (
                <>
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <circle cx="11" cy="11" r="8" />
                    <path d="m21 21-4.3-4.3" />
                  </svg>
                  Verify Now
                  <kbd className="shortcut-hint">Ctrl ↵</kbd>
                </>
              )}
            </button>
          </div>

          {/* Error Alert */}
          {error && (
            <div className="alert error-box" role="alert">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <path d="M12 8v4M12 16h.01" />
              </svg>
              <span>{error}</span>
            </div>
          )}

          {/* Result Panel */}
          {result && (
            <section className={`result-card ${isSafe ? "safe" : "danger"}`} aria-live="polite">
              <div className="result-top">
                <div className="verdict-wrap">
                  <span className="status-badge">
                    {isSafe ? "VERIFIED SAFE" : "HIGH RISK / SCAM"}
                  </span>
                  <h2>
                    {isSafe
                      ? "No Major Threats Detected"
                      : "Suspicious Activity Detected"}
                  </h2>
                </div>

                {result.riskScore !== undefined && (
                  <div className="risk-score-box">
                    <span className="risk-label">Risk Score</span>
                    <span className="risk-value">
                      {result.riskScore}
                      <small>/100</small>
                    </span>
                  </div>
                )}
              </div>

              {result.riskScore !== undefined && (
                <div className="risk-meter-track">
                  <div
                    className="risk-meter-fill"
                    style={{ width: `${Math.min(100, Math.max(0, result.riskScore))}%` }}
                  />
                </div>
              )}

              {/* English <-> Nepali Translate Button */}
              <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "12px" }}>
                <button
                  type="button"
                  className="sample-chip"
                  onClick={handleToggleLanguage}
                  disabled={translating}
                >
                  {translating
                    ? "Translating..."
                    : language === "ne"
                    ? "Show in English"
                    : "English → नेपाली"}
                </button>
              </div>

              <p className="explanation">{displayedExplanation}</p>

              {displayedRedFlags.length > 0 && (
                <div className="result-section">
                  <h3>{language === "ne" ? "पहिचान गरिएका खतराका संकेतहरू" : "Detected Red Flags"}</h3>
                  <ul className="flags-list">
                    {displayedRedFlags.map((flag, i) => (
                      <li key={i}>{flag}</li>
                    ))}
                  </ul>
                </div>
              )}

              {result.sources && result.sources.length > 0 && (
                <div className="result-section">
                  <h3>Reference Sources</h3>
                  <ul className="sources-list">
                    {result.sources.map((src, i) => (
                      <li key={i}>
                        <a href={src.url} target="_blank" rel="noreferrer">
                          <span>{src.title || src.url}</span>
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                            <polyline points="15 3 21 3 21 9" />
                            <line x1="10" y1="14" x2="21" y2="3" />
                          </svg>
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}
        </main>

        {/* Website / Domain Age Checker Card */}
        <section className="card domain-card">
          <div className="domain-header">
            <div className="domain-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
              </svg>
            </div>
            <div>
              <h2>Website Age & Authenticity Checker</h2>
              <p>Check how long any domain has been registered to spot newly created scam sites.</p>
            </div>
          </div>

          <form className="domain-form" onSubmit={handleCheckDomain}>
            <input
              type="text"
              className="domain-input"
              placeholder="Enter domain or URL (e.g., www.google.com)"
              value={domainInput}
              onChange={(e) => setDomainInput(e.target.value)}
            />
            <button
              type="submit"
              className="verify-btn domain-btn"
              disabled={domainLoading || !domainInput.trim()}
            >
              {domainLoading ? (
                <>
                  <span className="spinner" />
                  Checking...
                </>
              ) : (
                "Check Age"
              )}
            </button>
          </form>

          {domainError && (
            <div className="alert error-box" role="alert">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <path d="M12 8v4M12 16h.01" />
              </svg>
              <span>{domainError}</span>
            </div>
          )}

          {domainResult && (
            <div className={`domain-result ${getDomainTone(domainResult.trustLevel)}`}>
              <div className="domain-result-top">
                <div>
                  <span className="status-badge domain-badge">
                    {domainResult.trustLevel}
                  </span>
                  <h3>{domainResult.domain}</h3>
                </div>
                <div className="age-highlight">
                  <span className="risk-label">Domain Age</span>
                  <strong>{domainResult.ageText}</strong>
                </div>
              </div>

              <div className="domain-stats-grid">
                <div className="stat-item">
                  <span>Registered On</span>
                  <strong>{domainResult.createdDate || "Not available"}</strong>
                </div>
                <div className="stat-item">
                  <span>Expires On</span>
                  <strong>{domainResult.expiresDate || "Not available"}</strong>
                </div>
                <div className="stat-item">
                  <span>Last Updated</span>
                  <strong>{domainResult.updatedDate || "Not available"}</strong>
                </div>
              </div>

              <p className="domain-note">{domainResult.summary}</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
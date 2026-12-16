import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import Landing from "./Landing";
import "./index.css";

// "/" is the landing page; the case file app lives at "/app".
const isApp = window.location.pathname.replace(/\/+$/, "").startsWith("/app");

createRoot(document.getElementById("root")!).render(<StrictMode>{isApp ? <App /> : <Landing />}</StrictMode>);

import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import { startVisitorAnalytics } from "@/lib/visitorAnalytics";
import "./index.css";

startVisitorAnalytics();

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

import { Router } from "express";

import {
  eventPublicPathsHandler,
  eventSlugsHandler,
  getEventByPublicPathHandler,
  getEventHandler,
  listEventsHandler,
  prepareEventCheckoutHandler
} from "./events.controller";

export const eventsRoutes = Router();

eventsRoutes.get("/", listEventsHandler);
eventsRoutes.get("/sitemap/slugs", eventSlugsHandler);
eventsRoutes.get("/sitemap/public-paths", eventPublicPathsHandler);
eventsRoutes.get("/public/:path", getEventByPublicPathHandler);
eventsRoutes.post("/:slug/prepare-checkout", prepareEventCheckoutHandler);
eventsRoutes.get("/:slug", getEventHandler);

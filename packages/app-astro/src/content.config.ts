import { defineCollection } from "astro:content";
import { z } from "astro/zod";
import { createContentLoader } from "./lib/content/loader";

const pageSchema = z.object({
  page: z.any(),
});

const pages = defineCollection({
  loader: createContentLoader("markdown"),
  schema: pageSchema,
});

const cosensePages = defineCollection({
  loader: createContentLoader("cosense"),
  schema: pageSchema,
});

const links = defineCollection({
  loader: createContentLoader("link"),
  schema: pageSchema,
});

export const collections = { pages, cosense: cosensePages, links };

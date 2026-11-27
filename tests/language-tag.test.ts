import { describe, expect, test } from "bun:test";
import {
  canonicalLanguageTag,
  openGraphLocale,
  splitLanguageSuffix,
  typographyScript,
} from "../src/lib/language-tag";

const languages = ["ja", "en", "fr", "zh-Hant"];

describe("canonicalLanguageTag", () => {
  test("実在する言語タグだけを受け付ける", () => {
    expect(canonicalLanguageTag("en")).toBe("en");
    expect(canonicalLanguageTag("EN")).toBe("en");
    expect(canonicalLanguageTag("zh-Hant")).toBe("zh-Hant");
    expect(canonicalLanguageTag("iw")).toBe("he");
    expect(canonicalLanguageTag("js")).toBeUndefined();
    expect(canonicalLanguageTag("und")).toBeUndefined();
    expect(canonicalLanguageTag("zh_hant")).toBeUndefined();
    expect(canonicalLanguageTag("")).toBeUndefined();
  });
});

describe("ファイル名の接尾辞", () => {
  test("設定した言語だけを剥がす", () => {
    expect(splitLanguageSuffix("hello", languages)).toEqual({ name: "hello", language: "ja" });
    expect(splitLanguageSuffix("hello.en", languages)).toEqual({ name: "hello", language: "en" });
    expect(splitLanguageSuffix("hello.fr", languages)).toEqual({ name: "hello", language: "fr" });
    expect(splitLanguageSuffix("hello.zh-Hant", languages)).toEqual({
      name: "hello",
      language: "zh-Hant",
    });
    expect(splitLanguageSuffix("foo.bar.en", languages)).toEqual({
      name: "foo.bar",
      language: "en",
    });
  });

  test("設定していない言語はファイル名の一部", () => {
    expect(splitLanguageSuffix("hello.de", languages)).toEqual({
      name: "hello.de",
      language: "ja",
    });
    expect(splitLanguageSuffix("OpenFront.io", languages)).toEqual({
      name: "OpenFront.io",
      language: "ja",
    });
    expect(splitLanguageSuffix("expand.ai", languages)).toEqual({
      name: "expand.ai",
      language: "ja",
    });
    expect(splitLanguageSuffix("roadmap.sh", languages)).toEqual({
      name: "roadmap.sh",
      language: "ja",
    });
    expect(splitLanguageSuffix("p5.js", languages)).toEqual({ name: "p5.js", language: "ja" });
    expect(splitLanguageSuffix("robots.txt", languages)).toEqual({
      name: "robots.txt",
      language: "ja",
    });
    expect(splitLanguageSuffix(".en", languages)).toEqual({ name: ".en", language: "ja" });
  });

  test("既定言語は一覧の先頭", () => {
    expect(splitLanguageSuffix("hello", ["fr", "ja"])).toEqual({ name: "hello", language: "fr" });
  });
});

test("OGP locale", () => {
  expect(openGraphLocale("en")).toBe("en_US");
  expect(openGraphLocale("ja")).toBe("ja_JP");
  expect(openGraphLocale("pt-BR")).toBe("pt_BR");
});

test("組版の系統", () => {
  expect(typographyScript("ja")).toBe("cjk");
  expect(typographyScript("zh-Hant")).toBe("cjk");
  expect(typographyScript("en")).toBe("latin");
  expect(typographyScript("fr")).toBe("latin");
});

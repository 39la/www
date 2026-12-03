import { describe, expect, test } from "bun:test";
import { homeDiscordEmbed } from "../src/lib/output/discord";

describe("homeDiscordEmbed", () => {
  test("Container / Section / ボタンの最小構成", () => {
    const payload = homeDiscordEmbed() as {
      component: {
        type: number;
        accent_color: number;
        components: { type: number; components?: unknown[] }[];
      };
    };

    expect(payload.component.type).toBe(17);
    expect(payload.component.accent_color).toBe(0x1463e4);
    expect(payload.component.components.map((component) => component.type)).toEqual([9, 14, 10, 1]);

    const actionRow = payload.component.components.at(-1);
    expect(actionRow?.components).toHaveLength(3);
  });

  test("3,000 バイト以内", () => {
    expect(Buffer.byteLength(JSON.stringify(homeDiscordEmbed()), "utf8")).toBeLessThanOrEqual(3000);
  });
});

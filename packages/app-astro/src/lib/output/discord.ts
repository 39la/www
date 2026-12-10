import { absoluteUrl, SITE_DESCRIPTION, SITE_NAME } from "../site";

/** cobalt の primary（#1463E4）。Discord の Container は 10 進数の RGB を取る。 */
const ACCENT_COLOR = 0x1463e4;

export interface DiscordTextDisplay {
  type: 10;
  content: string;
}

export interface DiscordDivider {
  type: 14;
  divider: true;
  spacing: 1;
}

export interface DiscordButton {
  type: 2;
  style: 5;
  label: string;
  url: string;
}

export interface DiscordActionRow {
  type: 1;
  components: DiscordButton[];
}

export interface DiscordThumbnail {
  type: 11;
  media: { url: string };
  description: string;
}

export interface DiscordSection {
  type: 9;
  components: DiscordTextDisplay[];
  accessory: DiscordThumbnail;
}

export type DiscordComponent =
  | DiscordSection
  | DiscordDivider
  | DiscordTextDisplay
  | DiscordActionRow;

export interface DiscordComponentEmbed {
  component: {
    type: 17;
    accent_color: number;
    components: DiscordComponent[];
  };
}

/**
 * トップページ用の Discord Component Embed。
 *
 * Discord はこの JSON があると通常の OG カードの代わりに独自レイアウトを出す。
 * 失敗時は OG カードにフォールバックするので、通常の meta も必ず併用する。
 * 3,000 バイト制限があるため、トップだけに限定して小さく保つ。
 */
export function homeDiscordEmbed(): DiscordComponentEmbed {
  const site = absoluteUrl("/");

  return {
    component: {
      type: 17,
      accent_color: ACCENT_COLOR,
      components: [
        {
          type: 9,
          components: [
            {
              type: 10,
              content: `# ${SITE_NAME}\n${SITE_DESCRIPTION}`,
            },
          ],
          accessory: {
            type: 11,
            media: { url: absoluteUrl("/apple-touch-icon.png") },
            description: SITE_NAME,
          },
        },
        { type: 14, divider: true, spacing: 1 },
        { type: 10, content: "更新順・作成順・名前順で読めます。" },
        {
          type: 1,
          components: [
            { type: 2, style: 5, label: "更新順", url: site },
            { type: 2, style: 5, label: "作成順", url: absoluteUrl("/created/") },
            { type: 2, style: 5, label: "名前順", url: absoluteUrl("/name/") },
          ],
        },
      ],
    },
  };
}

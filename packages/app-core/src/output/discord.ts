import type { SiteInfo } from "../site";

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

function absolute(site: SiteInfo, pathname: string): string {
  return new URL(pathname, `${site.url}/`).href;
}

export function homeDiscordEmbed(site: SiteInfo): DiscordComponentEmbed {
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
              content: `# ${site.name}\n${site.description}`,
            },
          ],
          accessory: {
            type: 11,
            media: { url: absolute(site, "/apple-touch-icon.png") },
            description: site.name,
          },
        },
        { type: 14, divider: true, spacing: 1 },
        { type: 10, content: "更新順・作成順・名前順で読めます。" },
        {
          type: 1,
          components: [
            { type: 2, style: 5, label: "更新順", url: absolute(site, "/") },
            { type: 2, style: 5, label: "作成順", url: absolute(site, "/created/") },
            { type: 2, style: 5, label: "名前順", url: absolute(site, "/name/") },
          ],
        },
      ],
    },
  };
}

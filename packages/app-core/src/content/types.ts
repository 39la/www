export interface ContentSource {
  name: string;
  dir: string;
  formats?: string[];
  include?: string[];
  ignoreFiles?: string[];
}

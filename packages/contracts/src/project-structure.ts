export type StructureEntry = {
  id: string;
  name: string;
  kind: 'skill' | 'agent' | 'plugin' | 'hook';
  path: string;
  children?: StructureEntry[];
};

export type ProjectStructure = {
  project: StructureEntry[];
  user: StructureEntry[];
  catalogUnavailable: boolean;
};

export type StructureSearchItem = {
  entry: Pick<StructureEntry, 'id' | 'kind' | 'name' | 'path'>;
  name: string;
  path: string;
  parents: string[];
  file?: string;
  terms?: string[];
  matcher?: string;
};

export type StructureDetail = {
  path: string;
  text: string;
  skillDescription?: string;
  skillUpdatePath?: string;
  skillSource?: { digest: string; referenceDigest?: string };
  relations: {
    label: string;
    file: string;
    line: number;
    command?: string;
    available: boolean;
  }[];
  hook?: {
    event: string;
    matcher: string | null;
    actions: { type: string; target: string | null }[];
  };
  usedIn: {
    id: string;
    name: string;
    version: number;
    step: string;
    title: string;
    sourceChanged: boolean;
  }[];
};

export function createStore() {
  return {
    connected: false,
    connecting: false,
    device: {
      name: "",
      firmwareFork: "",
      firmwareVersion: "",
      sdTotal: 0,
      sdFree: 0,
    },
    roots: [{ path: "/ext/dolphin", label: "/ext/dolphin", primary: true }],
    assetPacks: [],
    currentRoot: "__ALL__",

    animations: [],
    savedSnapshot: "",
    savedRootSnapshots: new Map(),
    needsReboot: false,

    // Filters & sorting
    filter: "all",
    search: "",
    sort: "active_first",
    loadingList: false,

    // Multi-selection (keyed by anim.id = `${root}/${name}`)
    selectedIds: new Set(),
    lastSelectedId: null,

    // Detail modal
    detailAnimId: null,
    detailPaused: false,

    // Delete modal (array of anim.id)
    deleteTargets: [],
    deleting: false,

    // Import modal
    importPackages: [],
    importSelected: new Set(),
    importing: false,
  };
}

export function snapshotAnimations(animations) {
  return JSON.stringify(
    animations.map((a) => ({
      id: a.id,
      a: Boolean(a.active),
      w: Number(a.weight),
      l0: Number(a.minLevel),
      l1: Number(a.maxLevel),
      b0: Number(a.minButthurt),
      b1: Number(a.maxButthurt),
    }))
  );
}

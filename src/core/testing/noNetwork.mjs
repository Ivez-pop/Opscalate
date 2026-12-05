// Test-only preload: any network call fails loudly.
globalThis.fetch = async (url) => {
  throw new Error(`Network call attempted: ${url}`);
};

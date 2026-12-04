// Installs an unpacked extension in a Chrome session started with BiDi enabled.
export async function loadExtension(driver, path) {
  const bidi = await driver.getBidi();
  const response = await bidi.send({ method: 'webExtension.install', params: { extensionData: { type: 'path', path } } });
  if (!response.result?.extension) throw new Error(`Extension was not installed: ${JSON.stringify(response)}`);
  return response.result.extension;
}

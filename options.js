const defaults = { giphyKey: "", size: "medium", rating: "pg", hoverPlay: false };
const field = name => document.getElementById(name);

chrome.storage.local.get(defaults).then(stored => {
  for (const name in defaults) {
    if (name === "hoverPlay") field(name).checked = stored[name];
    else field(name).value = stored[name];
  }
});

field("save").onclick = async () => {
  await chrome.storage.local.set({
    giphyKey: field("giphyKey").value.trim(),
    size: field("size").value,
    rating: field("rating").value,
    hoverPlay: field("hoverPlay").checked
  });
  field("msg").textContent = "Saved.";
};

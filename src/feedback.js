"use strict";
const REPO = "https://github.com/GoBloxy/MarginFolk";
function feedbackLinks(version) {
  const bug = new URL(`${REPO}/issues/new`);
  bug.searchParams.set("template", "bug.yml");
  bug.searchParams.set("versions", `Marginfolk ${version}`);
  return {
    bug: { label: "Report a bug", href: bug.toString() },
    feature: {
      label: "Suggest a feature",
      href: `${REPO}/issues/new?template=feature.yml`,
    },
    star: { label: "Star on GitHub", href: REPO },
  };
}
function appendFeedback(parent, version) {
  const doc = parent.ownerDocument,
    details = doc.createElement("details"),
    summary = doc.createElement("summary");
  details.className = "pit-feedback";
  summary.textContent = "Help & feedback";
  details.appendChild(summary);
  for (const [kind, item] of Object.entries(feedbackLinks(version))) {
    const link = doc.createElement("a");
    link.textContent = item.label;
    link.href = item.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.className = "external-link";
    link.dataset.feedback = kind;
    details.appendChild(link);
  }
  parent.appendChild(details);
}
module.exports = { feedbackLinks, appendFeedback };

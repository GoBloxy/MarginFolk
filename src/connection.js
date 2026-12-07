"use strict";

function connectionIssue(error, stage = "network") {
  const code = String(error?.code || ""),
    message = String(error?.message || "Connection closed.").slice(0, 400);
  if (code === "ECONNREFUSED")
    return {
      code,
      stage,
      message: "The room connection was refused.",
      hint: "Ask your friend to open their saved room and copy a fresh invite. Check that its address and port match the room that is currently online.",
    };
  if (["ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH", "EHOSTDOWN"].includes(code))
    return {
      code,
      stage,
      message: "Your friend's room could not be reached.",
      hint: "Check the host's current Wi-Fi address, that both devices are on the same LAN, and that the host allows Obsidian's incoming connection. Guest Wi-Fi isolation can also block devices on the same router.",
    };
  if (["EACCES", "EPERM"].includes(code))
    return {
      code,
      stage,
      message: "This computer blocked the room connection.",
      hint: "Check the network permissions for Obsidian, then retry.",
    };
  if (["ENOTFOUND", "EAI_AGAIN"].includes(code))
    return {
      code,
      stage,
      message: "The invite's host name could not be found.",
      hint: "Ask your friend for a fresh invite using their current LAN address.",
    };
  if (stage === "authentication")
    return {
      code,
      stage,
      message: "The device was reached, but the room handshake failed.",
      hint: "Use a fresh invite from the room that is online and compatible Marginfolk versions on both computers. If you copied a plugin folder, do not copy its private data.json settings between people.",
    };
  return {
    code,
    stage,
    message,
    hint: "One person must keep their saved room online while the other joins its current invite. Rooms need a directly reachable LAN or private VPN connection.",
  };
}

module.exports = { connectionIssue };

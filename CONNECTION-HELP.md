# Study room connection checks

One person keeps their saved room online; the other joins that person's invitation. If both people join each other's invitations, neither original host stays online. Choose **Host my saved room instead** on one computer, copy its current invite, and join from the other computer.

Version 2.3.2 keeps the latest connection failure and its target address/port visible. **Retry connection** starts a fresh attempt after an error; automatic retries also continue. An existing handshake is allowed to finish before another attempt can start. The microphone remains off until explicitly joined.

## Check the actual endpoint

Use the host address and port from a freshly copied invite. A saved invite can point at a former Wi-Fi address. On the host, open the reusable invite section, refresh LAN addresses, and choose the Wi-Fi interface that is reachable from the other computer.

The host must be listening on the invite's port. For example, on Linux, if the current invite says port 39927:

```sh
ss -ltnp 'sport = :39927'
```

Look for a listener on the LAN address or `0.0.0.0`. No output means that port is not currently listening; copy a fresh invite from the online room. A firewall allowance does not create a listener.

If it is listening but the other computer's connection times out, check the current address, host/network firewall, router client/AP isolation, and whether either computer is on guest Wi-Fi. The same Wi-Fi name alone does not guarantee that peer-to-peer traffic is allowed. Do not infer a particular firewall is responsible just from a timeout.

To identify common Linux firewall tools, inspect `sudo ufw status` and `firewall-cmd --state`; a command may not be installed. Configure only the tool actually in use, for the current room port and trusted friend's address. The plugin does not modify firewalls or router configuration. The [Ubuntu UFW guide](https://ubuntu.com/server/docs/how-to/security/firewalls/) and [firewalld documentation](https://firewalld.org/documentation/man-pages/firewall-cmd.html) describe host-specific rules and active zones.

If UFW is active, `sudo ufw status verbose` shows its defaults and allowed ports. An allowance for another port does not open the room's port. After confirming a listener exists, an example host rule is below; replace both the sample guest IP and port with the actual values:

```sh
sudo ufw allow proto tcp from 192.168.1.20 to any port 39927
```

An empty `ss` result and a missing firewall allowance are separate issues. First open the correct room and obtain its current port, then check the relevant network rule. If this host remains unreachable, try keeping the saved room online on the other computer and join its fresh invitation instead.

## Other failures

- **Connection refused:** the address answered without accepting the port, or an explicit network rule rejected it. Confirm the online host's current port/invite.
- **Device reached, handshake failed:** refresh the invite and update Marginfolk on both computers. Each person needs their own plugin settings; share clean release program files, not `data.json` or saved invitation/history files.
- **Connecting across different networks:** direct private VPN connectivity may work, but a plain Wi-Fi LAN address is not reachable over the public internet. No cloud relay is included.
- **Pen stroke gets interrupted:** update both computers to 2.3.2 or later. Remote scene updates wait for a local pen/drag gesture to finish before being applied.

When reporting a problem, include plugin/Obsidian version, OS, current host/port, the visible error, and any listening-port output. Omit invitation keys and private notes.

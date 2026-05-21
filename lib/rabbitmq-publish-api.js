const { URL } = require("url");

function parseQueueFromManagementUrl(queueUrl) {
  const hash = queueUrl.split("#")[1] || "";
  const parts = hash.replace(/^\//, "").split("/").filter(Boolean);
  if (parts[0] !== "queues" || parts.length < 3) {
    throw new Error("URL de cola no válida para extraer vhost y routing key.");
  }
  return {
    vhost: decodeURIComponent(parts[1]),
    routingKey: decodeURIComponent(parts[2]),
  };
}

function managementApiBase(queueUrl) {
  const u = new URL(queueUrl.split("#")[0]);
  return `${u.protocol}//${u.host}`;
}

async function publishMessage({ managementBase, vhost, routingKey, username, password, payload }) {
  const encodedVhost = encodeURIComponent(vhost);
  const url = `${managementBase}/api/exchanges/${encodedVhost}/amq.default/publish`;
  const body = {
    properties: {},
    routing_key: routingKey,
    payload: typeof payload === "string" ? payload : JSON.stringify(payload),
    payload_encoding: "string",
  };

  const auth = Buffer.from(`${username}:${password}`).toString("base64");
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`RabbitMQ API ${res.status}: ${text.slice(0, 200)}`);
  }

  const data = await res.json();
  if (data.routed === false) {
    throw new Error("Mensaje no enrutado (routed: false). Revise routing key y cola.");
  }
  return data;
}

module.exports = {
  parseQueueFromManagementUrl,
  managementApiBase,
  publishMessage,
};

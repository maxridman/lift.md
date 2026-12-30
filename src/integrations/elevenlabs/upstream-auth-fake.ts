import { generateKeyPairSync, sign } from "node:crypto";

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** Signs connections as ElevenLabs does, with a key made for the test. */
export function signedConnection(engineId: string) {
  const { publicKey, privateKey } = generateKeyPairSync("ml-dsa-44");
  const { pub } = publicKey.export({ format: "jwk" }) as { pub: string };
  const issuer = "https://api.elevenlabs.io/v1/oidc/workspaces/ws_test";
  return {
    engine: { engineId, issuer, keys: [{ kid: "k1", pub }] },
    header(url: string, now = new Date(), claims: object = {}, head: object = {}) {
      const iat = Math.floor(now.getTime() / 1000);
      const signed = `${encode({ alg: "ML-DSA-44", kid: "k1", typ: "JWT", ...head })}.${encode({
        iss: issuer,
        sub: engineId,
        aud: url,
        workspace_id: "ws_test",
        speech_engine_id: engineId,
        iat,
        exp: iat + 300,
        ...claims,
      })}`;
      const signature = sign(null, Buffer.from(signed, "ascii"), privateKey);
      return `Bearer ${signed}.${signature.toString("base64url")}`;
    },
  };
}

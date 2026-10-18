# Text sync v1
WSS `/v1/collaboration?projectId=UUID&workId=UUID&branchId=UUID&documentId=UUID&epoch=UUID`.
Exact Origin and active full MFA session cookie required; current grants checked for each exchange. Document scope comes from server actor, never organization/client author fields.
JSON frames: `{type:"sync",vector?:base64}`; `{type:"update",messageId:UUID,update:base64}`; `{type:"presence",nodeId:UUID,offset:integer}`.
Response `sync`: epoch, sequence, structural version, ack:{messageId,sequence}|null, update base64, nodes structural projection. ACK follows PostgreSQL commit. Same ID and bytes returns original ACK; different bytes with same ID fails. Text Yjs roots only existing node UUID; no metadata, embeds or marks. Errors close connection; STALE_EPOCH requires explicit local comparison, never replay.
Presence server assigns userId; presence-left on disconnect. Not stored. Server pings every 2s, idle timeout 60s. One DB lease owner per document, lease 5s with fencing, busy handshake rejects (retry with backoff). On reconnect send state vector + pending original IDs; never generate a second ID for the same buffered message.
Limits: 65535-byte unfragmented masked UTF8 text frames, 64KiB update, 2MiB document, no extensions/compression/binary.

Server structural commands serialize on the same working document and increment sequence; original text updates retain their dedup sequence. Legacy generic commands reject once collaborative state exists. Removed UUID roots may remain in CRDT tombstone history but incoming updates may not edit them.

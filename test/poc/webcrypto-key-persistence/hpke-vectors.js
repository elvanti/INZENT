// RFC 9180 부록 A.3.1 (DHKEM(P-256, HKDF-SHA256), HKDF-SHA256, AES-128-GCM, mode 0 base) 수신 측 값. RFC 원문에서 스크립트로 추출함.
// 주의: RFC 9180에는 이 KEM·KDF 조합의 AES-256-GCM 벡터가 없다. 이 값은 AES-128-GCM(aead_id=1)용이다.
window.BOZONE_RFC9180_A31 = {
  "kemId": 16,
  "kdfId": 1,
  "aeadId": 1,
  "mode": 0,
  "info": "4f6465206f6e2061204772656369616e2055726e",
  "pkRm": "04fe8c19ce0905191ebc298a9245792531f26f0cece2460639e8bc39cb7f706a826a779b4cf969b8a0e539c7f62fb3d30ad6aa8f80e30f1d128aafd68a2ce72ea0",
  "skRm": "f3ce7fdae57e1a310d87f1ebbde6f328be0a99cdbcadf4d6589cf29de4b8ffd2",
  "enc": "04a92719c6195d5085104f469a8b9814d5838ff72b60501e2c4466e5e67b325ac98536d7b61a1af4b78e5b7f951c0900be863c403ce65c9bfcb9382657222d18c4",
  "shared_secret": "c0d26aeab536609a572b07695d933b589dcf363ff9d93c93adea537aeabb8cb8",
  "key": "868c066ef58aae6dc589b6cfdd18f97e",
  "base_nonce": "4e0bc5018beba4bf004cca59",
  "key_schedule_context": "00b88d4e6d91759e65e87c470e8b9141113e9ad5f0c8ceefc1e088c82e6980500798e486f9c9c09c9b5c753ac72d6005de254c607d1b534ed11d493ae1c1d9ac85",
  "secret": "2eb7b6bf138f6b5aff857414a058a3f1750054a9ba1f72c2cf0684a6f20b10e1",
  "encryptions": [
    {
      "pt": "4265617574792069732074727574682c20747275746820626561757479",
      "aad": "436f756e742d30",
      "nonce": "4e0bc5018beba4bf004cca59",
      "ct": "5ad590bb8baa577f8619db35a36311226a896e7342a6d836d8b7bcd2f20b6c7f9076ac232e3ab2523f39513434",
      "seq": 0
    },
    {
      "pt": "4265617574792069732074727574682c20747275746820626561757479",
      "aad": "436f756e742d31",
      "nonce": "4e0bc5018beba4bf004cca58",
      "ct": "fa6f037b47fc21826b610172ca9637e82d6e5801eb31cbd3748271affd4ecb06646e0329cbdf3c3cd655b28e82",
      "seq": 1
    },
    {
      "pt": "4265617574792069732074727574682c20747275746820626561757479",
      "aad": "436f756e742d323535",
      "nonce": "4e0bc5018beba4bf004ccaa6",
      "ct": "2ad71c85bf3f45c6eca301426289854b31448bcf8a8ccb1deef3ebd87f60848aa53c538c30a4dac71d619ee2cd",
      "seq": 255
    }
  ]
};

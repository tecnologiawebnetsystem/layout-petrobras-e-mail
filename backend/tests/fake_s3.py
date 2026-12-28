"""
Client S3 falso em memória para testes.

Implementa apenas as operações do boto3 usadas pela aplicação
(put/get/head/delete_object e generate_presigned_url), levantando
botocore.exceptions.ClientError nos mesmos cenários que o S3 real.
"""

from __future__ import annotations

import hashlib
import io
from datetime import datetime, timezone
from typing import Any, Dict, Optional, Tuple
from urllib.parse import quote

from botocore.exceptions import ClientError


def _client_error(code: str, message: str, operation: str) -> ClientError:
    return ClientError({"Error": {"Code": code, "Message": message}}, operation)


class FakeS3Client:
    def __init__(self) -> None:
        self.objects: Dict[Tuple[str, str], Dict[str, Any]] = {}

    def put_object(
        self,
        *,
        Bucket: str,
        Key: str,
        Body: bytes | str = b"",
        ContentType: Optional[str] = None,
        Metadata: Optional[Dict[str, str]] = None,
        **_: Any,
    ) -> Dict[str, Any]:
        data = Body.encode("utf-8") if isinstance(Body, str) else bytes(Body)
        etag = f'"{hashlib.md5(data).hexdigest()}"'
        self.objects[(Bucket, Key)] = {
            "Body": data,
            "ContentType": ContentType or "binary/octet-stream",
            "ETag": etag,
            "LastModified": datetime.now(timezone.utc),
            "Metadata": dict(Metadata or {}),
        }
        return {"ETag": etag}

    def _get(self, bucket: str, key: str, operation: str, missing_code: str) -> Dict[str, Any]:
        obj = self.objects.get((bucket, key))
        if obj is None:
            raise _client_error(missing_code, f"Key not found: {key}", operation)
        return obj

    def _meta(self, obj: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "ContentType": obj["ContentType"],
            "ContentLength": len(obj["Body"]),
            "ETag": obj["ETag"],
            "LastModified": obj["LastModified"],
            "Metadata": dict(obj["Metadata"]),
        }

    def get_object(self, *, Bucket: str, Key: str, **_: Any) -> Dict[str, Any]:
        obj = self._get(Bucket, Key, "GetObject", "NoSuchKey")
        return {"Body": io.BytesIO(obj["Body"]), **self._meta(obj)}

    def head_object(self, *, Bucket: str, Key: str, **_: Any) -> Dict[str, Any]:
        # O S3 real responde HEAD de objeto ausente com código "404".
        return self._meta(self._get(Bucket, Key, "HeadObject", "404"))

    def delete_object(self, *, Bucket: str, Key: str, **_: Any) -> Dict[str, Any]:
        self.objects.pop((Bucket, Key), None)
        return {}

    def generate_presigned_url(
        self,
        ClientMethod: str,
        Params: Optional[Dict[str, Any]] = None,
        ExpiresIn: int = 3600,
        HttpMethod: Optional[str] = None,
    ) -> str:
        params = Params or {}
        bucket = params.get("Bucket", "")
        key = quote(params.get("Key", ""))
        return (
            f"https://{bucket}.s3.amazonaws.com/{key}"
            f"?X-Amz-Expires={ExpiresIn}&X-Amz-Signature=fake&method={ClientMethod}"
        )

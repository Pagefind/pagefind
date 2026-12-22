import asyncio
import base64
import json
import os
import sys
import unittest
from contextlib import asynccontextmanager
from functools import partial
from typing import AsyncIterator
from unittest.mock import patch

from pagefind.service import PagefindService


@asynccontextmanager
async def run_service(
    script: str = "import sys; sys.stdin.buffer.read()",
) -> AsyncIterator[PagefindService]:
    launch = partial(asyncio.create_subprocess_exec, sys.executable, "-c", script)
    with (
        patch.dict(os.environ, PAGEFIND_BINARY_PATH=sys.executable),
        patch("asyncio.create_subprocess_exec", launch),
    ):
        async with PagefindService() as service:
            yield service


class TestPagefindService(unittest.IsolatedAsyncioTestCase):
    async def test_process_exit_fails_pending_and_subsequent_requests(self) -> None:
        # Read two complete requests before exiting without a response.
        script = """
import sys
for _ in range(2):
    for byte in iter(lambda: sys.stdin.buffer.read(1), b''):
        if byte == b',':
            break
sys.exit(42)
"""
        async with run_service(script) as service:
            results = await asyncio.wait_for(
                asyncio.gather(
                    service.create_index(),
                    service.create_index(),
                    return_exceptions=True,
                ),
                timeout=5,
            )
            for error in results:
                if not isinstance(error, ConnectionError):
                    self.fail(f"Expected ConnectionError, got {error!r}")
                self.assertIn("Pagefind", str(error))
                self.assertIsInstance(error.__cause__, asyncio.IncompleteReadError)
            with patch.object(service._backend.stdin, "write") as write:
                with self.assertRaisesRegex(ConnectionError, "Pagefind"):
                    await asyncio.wait_for(service.create_index(), timeout=5)
                write.assert_not_called()

    async def test_broken_pipe_fails_request(self) -> None:
        async with run_service() as service:
            with patch.object(
                service._backend.stdin, "drain", side_effect=BrokenPipeError
            ):
                with self.assertRaisesRegex(ConnectionError, "Pagefind") as caught:
                    await service.create_index()
            self.assertIsInstance(caught.exception.__cause__, BrokenPipeError)
            self.assertFalse(service._responses)

    async def test_cancelled_request_does_not_discard_next_reply(self) -> None:
        async with run_service() as service:
            service._message_id = 1
            service._responses[1] = asyncio.get_running_loop().create_future()
            service._responses[1].cancel()

            async def drain() -> None:
                assert service._backend.stdout is not None
                for message_id in (1, 2):
                    response = {
                        "message_id": message_id,
                        "payload": {"type": "NewIndex", "index_id": message_id},
                    }
                    data = base64.b64encode(json.dumps(response).encode())
                    service._backend.stdout.feed_data(data + b",")
                # A reply received before a write error takes precedence.
                await asyncio.wait([service._responses[2]])
                raise BrokenPipeError

            with patch.object(service._backend.stdin, "drain", drain):
                index = await asyncio.wait_for(service.create_index(), timeout=5)
            self.assertEqual(index._index_id, 2)

    async def test_close_during_reader_failure(self) -> None:
        async with run_service() as service:
            sent = asyncio.Event()
            with patch.object(service._backend.stdin, "drain", side_effect=sent.set):
                request = asyncio.create_task(service.create_index())
                await asyncio.wait_for(sent.wait(), timeout=5)
            assert service._backend.stdout is not None
            service._backend.stdout.feed_data(b",")
        with self.assertRaises(ConnectionError) as caught:
            await asyncio.wait_for(request, timeout=5)
        self.assertIsInstance(caught.exception.__cause__, json.JSONDecodeError)
        self.assertIsNotNone(service._backend.returncode)

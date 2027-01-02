"""Local fixture for the ignored Rust test. Requires asyncssh. No real profiles or servers."""
import asyncio
import os
from pathlib import Path
import tempfile
import asyncssh

async def main():
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp) / 'data'
        root.mkdir()
        with (root / 'input').open('wb') as file:
            file.truncate(50 * 1024 * 1024)
        host = asyncssh.generate_private_key('ssh-ed25519')
        client = asyncssh.generate_private_key('ssh-ed25519')
        keypath = Path(temp) / 'client'
        client.write_private_key(keypath)
        keypath.chmod(0o600)

        class Server(asyncssh.SSHServer):
            def public_key_auth_supported(self):
                return True

            def validate_public_key(self, username, key):
                return username == 'fixture' and key == client.convert_to_public()

        async with asyncssh.listen('127.0.0.1', 0, server_factory=Server, server_host_keys=[host],
                sftp_factory=lambda channel: asyncssh.SFTPServer(channel, chroot=str(root))) as server:
            env = dict(os.environ, HAPPIEST_FILES_PORT=str(server.get_port()),
                       HAPPIEST_FILES_SSH_KEY=str(keypath), HAPPIEST_FILES_FINGERPRINT=host.get_fingerprint())
            test = await asyncio.create_subprocess_exec('cargo','test','--lib','loopback_large_download',
                    '--','--ignored','--nocapture',env=env,cwd='src-tauri')
            return await test.wait()

if __name__ == '__main__':
    raise SystemExit(asyncio.run(main()))

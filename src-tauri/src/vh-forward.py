"""Multiplex loopback TCP connections for one Very Happy port forward."""
import asyncio
import struct

# Each direction starts with 16 DATA frames (256 KiB) of credit per TCP
# connection, below the 384 KiB service window so one download cannot hold all
# of it. Return one credit after draining a frame to the destination socket.
FORWARD_HEADER = struct.Struct("!IBI")  # payload length, operation, connection id
OPEN, READY, DATA, FIN, CLOSE, CREDIT, ERROR, KEEPALIVE = range(8)
FORWARD_CHUNK = 16384
FORWARD_WINDOW = 16


async def forward_connections(transport, host, port):
    reader, writer = await asyncio.open_connection(sock=transport)
    channels = {}
    output_lock = asyncio.Lock()

    async def send(op, number, body=b""):
        async with output_lock:
            writer.write(FORWARD_HEADER.pack(len(body), op, number) + body)
            await writer.drain()

    async def serve(number, incoming, credit):
        peer = None
        try:
            source, peer = await asyncio.wait_for(asyncio.open_connection(host, port), 8)
            await send(READY, number)

            async def download():
                while True:
                    await credit.acquire()
                    chunk = await source.read(FORWARD_CHUNK)
                    if not chunk:
                        await send(FIN, number)
                        return
                    await send(DATA, number, chunk)

            async def upload():
                while True:
                    chunk = await incoming.get()
                    if chunk is None:
                        peer.write_eof()
                        return
                    peer.write(chunk)
                    await peer.drain()
                    await send(CREDIT, number)

            pumps = [asyncio.create_task(download()), asyncio.create_task(upload())]
            try:
                await asyncio.gather(*pumps)
            finally:
                for pump in pumps:
                    pump.cancel()
                await asyncio.gather(*pumps, return_exceptions=True)
        except (OSError, asyncio.TimeoutError) as error:
            await send(ERROR, number, str(error).encode()[:256])
        finally:
            if peer:
                peer.close()
            channels.pop(number, None)

    try:
        while True:
            # The desktop sends an idle keepalive. Reap orphaned helpers even if the
            # daemon never receives kill-terminal after a client/network failure.
            header = await asyncio.wait_for(reader.readexactly(FORWARD_HEADER.size), 120)
            size, op, number = FORWARD_HEADER.unpack(header)
            if size > FORWARD_CHUNK or (size and op != DATA):
                raise ValueError("Invalid forwarding frame")
            body = await reader.readexactly(size)
            if op == KEEPALIVE and number == 0:
                continue
            if op == OPEN:
                if number in channels or len(channels) >= 32:
                    await send(ERROR, number, b"Too many active connections")
                    continue
                incoming = asyncio.Queue(FORWARD_WINDOW + 1)
                credit = asyncio.Semaphore(FORWARD_WINDOW)
                task = asyncio.create_task(serve(number, incoming, credit))
                channels[number] = (task, incoming, credit)
            elif number in channels:
                task, incoming, credit = channels[number]
                if op == CLOSE:
                    task.cancel()
                    await asyncio.gather(task, return_exceptions=True)
                    channels.pop(number, None)
                elif op == CREDIT:
                    credit.release()
                elif op in (DATA, FIN):
                    incoming.put_nowait(body if op == DATA else None)
                else:
                    raise ValueError("Unexpected forwarding operation")
    except (asyncio.IncompleteReadError, asyncio.TimeoutError):
        pass
    finally:
        tasks = [task for task, _, _ in channels.values()]
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        writer.close()
        await writer.wait_closed()

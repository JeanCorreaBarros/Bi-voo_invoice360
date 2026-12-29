import dns from 'node:dns/promises'
import net from 'node:net'

const blocked = new net.BlockList()
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]
]) blocked.addSubnet(address, prefix, 'ipv4')

/**
 * Dirección IPv4 pública de un servidor que escribió el usuario. Las direcciones
 * internas se rechazan: por ahí se podría tocar la base de datos u otros
 * servicios del servidor. Hay que conectarse a la IP devuelta, no al nombre.
 */
export async function publicAddress(host) {
  if (process.env.EMAIL_ALLOW_PRIVATE_HOSTS === '1') return (await dns.lookup(host, { family: 4 })).address
  const addresses = await dns.lookup(host, { all: true, family: 4 })
  const address = addresses.find((a) => !blocked.check(a.address, 'ipv4'))?.address
  if (!address) throw new Error('Ese servidor no es una dirección pública')
  return address
}

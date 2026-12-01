import type { ConnectionSnapshot, Proxies } from '../domain/types';
const stamp = '2026-12-01T10:00:00.000Z';
const node = (name: string, delay: number) => ({
  name,
  type: 'Shadowsocks',
  history: [{ time: stamp, delay }],
});
const group = (name: string, all: string[], now: string, type = 'Selector') => ({
  name,
  type,
  all,
  now,
  history: [],
});
const nodes = [
  '🔗 香港/01 · 中转',
  '🏠 东京 A&B #1? 50%',
  '✈️ 新加坡 / 专线 02',
  '✈️ 洛杉矶 · 高带宽与流媒体专用超长节点名称',
  'literal%2Fname',
];
export function createMockData(): { proxies: Proxies; snapshot: ConnectionSnapshot } {
  return {
    proxies: {
      '🌐 默认出口': group('🌐 默认出口', ['🌏 地区选择', 'DIRECT'], '🌏 地区选择'),
      '🎬 流媒体': group('🎬 流媒体', ['🌏 地区选择', nodes[2], nodes[3]], nodes[2]),
      '💻 工作网络': group('💻 工作网络', [nodes[1], '🌏 地区选择', 'DIRECT'], nodes[1]),
      '🌏 地区选择': group('🌏 地区选择', [...nodes, '⚡ 自动优选', 'DIRECT'], nodes[0]),
      '⚡ 自动优选': group('⚡ 自动优选', nodes.slice(0, 3), nodes[0], 'URLTest'),
      ...Object.fromEntries(
        nodes.map((name, index) => [name, node(name, [38, 76, 54, 168, 0][index])]),
      ),
      DIRECT: { name: 'DIRECT', type: 'Direct', history: [] },
    },
    snapshot: {
      uploadTotal: 1284000,
      downloadTotal: 28340000,
      connections: [
        {
          id: 'demo/video#1',
          chains: [nodes[2], '🎬 流媒体'],
          metadata: { host: 'video.example.com', network: 'tcp', destinationPort: '443' },
          upload: 20480,
          download: 14300160,
        },
        {
          id: 'demo-work',
          chains: [nodes[1], '💻 工作网络'],
          metadata: { host: 'work.example.com', network: 'tcp', destinationPort: '443' },
          upload: 430080,
          download: 231200,
        },
        {
          id: 'demo-web',
          chains: [nodes[0], '🌏 地区选择', '🌐 默认出口'],
          metadata: { host: 'www.example.com', network: 'tcp', destinationPort: '443' },
          upload: 12000,
          download: 128000,
        },
        {
          id: 'demo-direct',
          chains: ['DIRECT'],
          metadata: { destinationIP: '192.0.2.10', network: 'udp', destinationPort: '53' },
          upload: 400,
          download: 800,
        },
      ],
    },
  };
}

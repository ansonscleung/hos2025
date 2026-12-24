import type { EstateSlug } from '../types';

export type WorkHubId =
  | 'central'
  | 'cwb'
  | 'tst'
  | 'mk'
  | 'kowloonEast'
  | 'sciencePark'
  | 'airport';

export interface WorkHubMeta {
  id: WorkHubId;
  nameZh: string;
  nameEn: string;
}

export const WORK_HUBS: readonly WorkHubMeta[] = [
  { id: 'central', nameZh: '中環／金鐘', nameEn: 'Central / Admiralty' },
  { id: 'cwb', nameZh: '銅鑼灣／灣仔', nameEn: 'Causeway Bay / Wan Chai' },
  { id: 'tst', nameZh: '尖沙咀', nameEn: 'Tsim Sha Tsui' },
  { id: 'mk', nameZh: '旺角', nameEn: 'Mong Kok' },
  { id: 'kowloonEast', nameZh: '九龍東（觀塘）', nameEn: 'Kowloon East' },
  { id: 'sciencePark', nameZh: '科學園／沙田', nameEn: 'Science Park / Sha Tin' },
  { id: 'airport', nameZh: '機場／東涌', nameEn: 'Airport / Tung Chung' },
];

export interface CommuteLeg {
  minutes: number;
  walkMin: number;
  transfers: number;
  routeZh: string;
  routeEn: string;
}

export interface EstateCommuteProfile {
  schoolNet: string;
  nearestMtrZh: string;
  nearestMtrEn: string;
  nearestMtrWalkMin: number;
  transitNoteZh?: string;
  transitNoteEn?: string;
  hubs: Record<WorkHubId, CommuteLeg>;
}

export const ESTATE_COMMUTE: Partial<Record<EstateSlug, EstateCommuteProfile>> = {
  'kai-yeung': {
    schoolNet: '34',
    nearestMtrZh: '宋皇臺站',
    nearestMtrEn: 'Sung Wong Toi',
    nearestMtrWalkMin: 5,
    hubs: {
      central: { minutes: 26, walkMin: 5, transfers: 1, routeZh: '屯馬綫 → 紅磡 → 東鐵綫過海', routeEn: 'Tuen Ma → Hung Hom → East Rail' },
      cwb: { minutes: 29, walkMin: 5, transfers: 2, routeZh: '屯馬綫 → 東鐵綫 → 港島綫', routeEn: 'Tuen Ma → East Rail → Island' },
      tst: { minutes: 19, walkMin: 5, transfers: 0, routeZh: '屯馬綫直達尖東', routeEn: 'Direct Tuen Ma to East TST' },
      mk: { minutes: 20, walkMin: 5, transfers: 1, routeZh: '屯馬綫 → 何文田／鑽石山轉觀塘綫', routeEn: 'Tuen Ma → Kwun Tong Line' },
      kowloonEast: { minutes: 18, walkMin: 5, transfers: 1, routeZh: '屯馬綫 → 鑽石山轉觀塘綫', routeEn: 'Tuen Ma → Diamond Hill → Kwun Tong' },
      sciencePark: { minutes: 36, walkMin: 5, transfers: 1, routeZh: '屯馬綫 → 大圍 → 東鐵綫／巴士', routeEn: 'Tuen Ma → Tai Wai → East Rail / Bus' },
      airport: { minutes: 48, walkMin: 5, transfers: 1, routeZh: '機場巴士 A22 或港鐵轉機鐵', routeEn: 'Airport bus A22 or MTR + AEL' },
    },
  },
  'hemma-sky': {
    schoolNet: '34',
    nearestMtrZh: '啟德站／宋皇臺站',
    nearestMtrEn: 'Kai Tak / Sung Wong Toi',
    nearestMtrWalkMin: 6,
    hubs: {
      central: { minutes: 27, walkMin: 6, transfers: 1, routeZh: '屯馬綫 → 紅磡 → 東鐵綫過海', routeEn: 'Tuen Ma → Hung Hom → East Rail' },
      cwb: { minutes: 30, walkMin: 6, transfers: 2, routeZh: '屯馬綫 → 東鐵綫 → 港島綫', routeEn: 'Tuen Ma → East Rail → Island' },
      tst: { minutes: 20, walkMin: 6, transfers: 0, routeZh: '屯馬綫直達尖東', routeEn: 'Direct Tuen Ma to East TST' },
      mk: { minutes: 21, walkMin: 6, transfers: 1, routeZh: '屯馬綫 → 鑽石山轉觀塘綫', routeEn: 'Tuen Ma → Kwun Tong Line' },
      kowloonEast: { minutes: 17, walkMin: 6, transfers: 1, routeZh: '屯馬綫 → 鑽石山轉觀塘綫', routeEn: 'Tuen Ma → Diamond Hill → Kwun Tong' },
      sciencePark: { minutes: 35, walkMin: 6, transfers: 1, routeZh: '屯馬綫 → 大圍 → 272K／東鐵綫', routeEn: 'Tuen Ma → Tai Wai → East Rail / Bus' },
      airport: { minutes: 49, walkMin: 6, transfers: 1, routeZh: '機場巴士 A22 或港鐵轉機鐵', routeEn: 'Airport bus A22 or MTR + AEL' },
    },
  },
  'ying-fai': {
    schoolNet: '95',
    nearestMtrZh: '坑口站／寶琳站',
    nearestMtrEn: 'Hang Hau / Po Lam',
    nearestMtrWalkMin: 12,
    transitNoteZh: '步行約 11–13 分鐘或轉乘小巴接駁',
    transitNoteEn: '11–13 min walk or short minibus feeder',
    hubs: {
      central: { minutes: 42, walkMin: 12, transfers: 1, routeZh: '將軍澳綫 → 北角／鰂魚涌轉港島綫', routeEn: 'TKO Line → Quarry Bay → Island Line' },
      cwb: { minutes: 36, walkMin: 12, transfers: 1, routeZh: '將軍澳綫 → 北角轉港島綫', routeEn: 'TKO Line → North Point → Island' },
      tst: { minutes: 40, walkMin: 12, transfers: 2, routeZh: '將軍澳綫 → 調景嶺 → 觀塘綫／荃灣綫', routeEn: 'TKO → Kwun Tong → Tsuen Wan Line' },
      mk: { minutes: 36, walkMin: 12, transfers: 1, routeZh: '將軍澳綫 → 調景嶺轉觀塘綫', routeEn: 'TKO Line → Tiu Keng Leng → Kwun Tong' },
      kowloonEast: { minutes: 24, walkMin: 12, transfers: 1, routeZh: '將軍澳綫 → 調景嶺轉觀塘綫往觀塘', routeEn: 'TKO Line → Kwun Tong Line' },
      sciencePark: { minutes: 54, walkMin: 12, transfers: 2, routeZh: '將軍澳綫 → 觀塘綫／巴士 98D/298', routeEn: 'MTR via Diamond Hill or Bus' },
      airport: { minutes: 75, walkMin: 12, transfers: 1, routeZh: '機場巴士 E22A／A29', routeEn: 'Airport bus E22A / A29' },
    },
  },
  'wui-hei': {
    schoolNet: '74',
    nearestMtrZh: '錦上路站',
    nearestMtrEn: 'Kam Sheung Road',
    nearestMtrWalkMin: 4,
    hubs: {
      central: { minutes: 43, walkMin: 4, transfers: 1, routeZh: '屯馬綫 → 南昌轉東涌綫／香港站', routeEn: 'Tuen Ma → Nam Cheong → Tung Chung Line' },
      cwb: { minutes: 48, walkMin: 4, transfers: 2, routeZh: '屯馬綫 → 紅磡 → 東鐵綫 → 港島綫', routeEn: 'Tuen Ma → East Rail → Island Line' },
      tst: { minutes: 34, walkMin: 4, transfers: 0, routeZh: '屯馬綫直達尖東', routeEn: 'Direct Tuen Ma to East TST' },
      mk: { minutes: 35, walkMin: 4, transfers: 1, routeZh: '屯馬綫 → 美孚轉荃灣綫', routeEn: 'Tuen Ma → Mei Foo → Tsuen Wan Line' },
      kowloonEast: { minutes: 46, walkMin: 4, transfers: 1, routeZh: '屯馬綫 → 鑽石山轉觀塘綫', routeEn: 'Tuen Ma → Diamond Hill → Kwun Tong' },
      sciencePark: { minutes: 48, walkMin: 4, transfers: 1, routeZh: '屯馬綫 → 紅磡／巴士 64K 往大埔', routeEn: 'Tuen Ma or Bus 64K via Tai Po' },
      airport: { minutes: 50, walkMin: 4, transfers: 0, routeZh: '機場巴士 E36P／A36 或港鐵轉機鐵', routeEn: 'Airport bus E36P / A36 or MTR' },
    },
  },
  'long-fung': {
    schoolNet: '72',
    nearestMtrZh: '朗屏站',
    nearestMtrEn: 'Long Ping',
    nearestMtrWalkMin: 9,
    hubs: {
      central: { minutes: 52, walkMin: 9, transfers: 1, routeZh: '屯馬綫 → 南昌轉東涌綫／香港站', routeEn: 'Tuen Ma → Nam Cheong → Tung Chung Line' },
      cwb: { minutes: 57, walkMin: 9, transfers: 2, routeZh: '屯馬綫 → 紅磡 → 東鐵綫 → 港島綫', routeEn: 'Tuen Ma → East Rail → Island Line' },
      tst: { minutes: 43, walkMin: 9, transfers: 0, routeZh: '屯馬綫直達尖東', routeEn: 'Direct Tuen Ma to East TST' },
      mk: { minutes: 44, walkMin: 9, transfers: 1, routeZh: '屯馬綫 → 美孚轉荃灣綫', routeEn: 'Tuen Ma → Mei Foo → Tsuen Wan Line' },
      kowloonEast: { minutes: 56, walkMin: 9, transfers: 1, routeZh: '屯馬綫 → 鑽石山轉觀塘綫／268C', routeEn: 'Tuen Ma → Kwun Tong / Bus 268C' },
      sciencePark: { minutes: 58, walkMin: 9, transfers: 1, routeZh: '屯馬綫／繁忙巴士往沙田', routeEn: 'Tuen Ma / peak express bus' },
      airport: { minutes: 56, walkMin: 9, transfers: 0, routeZh: '機場巴士 A36／E36', routeEn: 'Airport bus A36 / E36' },
    },
  },
  'yu-fung': {
    schoolNet: '98',
    nearestMtrZh: '東涌站（巴士接駁）',
    nearestMtrEn: 'Tung Chung (via bus)',
    nearestMtrWalkMin: 11,
    transitNoteZh: '現經迎東邨巴士往東涌站約 10–12 分鐘；東涌東站預計 2029 年落成',
    transitNoteEn: '10–12 min bus to Tung Chung station; Tung Chung East expected 2029',
    hubs: {
      central: { minutes: 48, walkMin: 11, transfers: 1, routeZh: '接駁巴士 → 東涌綫直達香港站', routeEn: 'Feeder bus → Tung Chung Line to HK' },
      cwb: { minutes: 54, walkMin: 11, transfers: 2, routeZh: '接駁巴士 → 東涌綫 → 港島綫', routeEn: 'Feeder bus → Tung Chung → Island' },
      tst: { minutes: 46, walkMin: 11, transfers: 2, routeZh: '東涌綫 → 荔景轉荃灣綫', routeEn: 'Tung Chung Line → Lai King → Tsuen Wan' },
      mk: { minutes: 44, walkMin: 11, transfers: 2, routeZh: '東涌綫 → 荔景轉荃灣綫', routeEn: 'Tung Chung Line → Lai King → Tsuen Wan' },
      kowloonEast: { minutes: 60, walkMin: 11, transfers: 2, routeZh: '東涌綫 → 南昌／九龍轉乘', routeEn: 'Tung Chung Line via Kowloon / Bus E22' },
      sciencePark: { minutes: 72, walkMin: 11, transfers: 2, routeZh: '東涌綫 → 巴士／港鐵轉東鐵綫', routeEn: 'Tung Chung Line + East Rail / Bus' },
      airport: { minutes: 18, walkMin: 3, transfers: 0, routeZh: '巴士 S52／S56／E21 直達機場', routeEn: 'Direct bus S52 / S56 / E21 to Airport' },
    },
  },
  'hemma-sapphire': {
    schoolNet: '46',
    nearestMtrZh: '觀塘站／彩虹站（巴士）',
    nearestMtrEn: 'Kwun Tong / Choi Hung (bus)',
    nearestMtrWalkMin: 15,
    transitNoteZh: '安達臣道以巴士／小巴接駁觀塘及彩虹站為主',
    transitNoteEn: 'Served primarily by feeder buses/minibuses to Kwun Tong & Choi Hung',
    hubs: {
      central: { minutes: 46, walkMin: 5, transfers: 1, routeZh: '過海巴士 613／接駁港鐵觀塘綫', routeEn: 'Cross-harbour 613 or feeder + MTR' },
      cwb: { minutes: 42, walkMin: 5, transfers: 0, routeZh: '過海巴士 613／601P 繁忙直達', routeEn: 'Peak bus 613 / 601P' },
      tst: { minutes: 38, walkMin: 5, transfers: 1, routeZh: '巴士 13X／接駁彩虹站轉港鐵', routeEn: 'Bus 13X or feeder via Choi Hung' },
      mk: { minutes: 34, walkMin: 5, transfers: 0, routeZh: '巴士 213D 直達旺角', routeEn: 'Direct bus 213D to Mong Kok' },
      kowloonEast: { minutes: 20, walkMin: 5, transfers: 0, routeZh: '巴士 213M／213B 往觀塘／藍田', routeEn: 'Bus 213M / 213B to Kwun Tong' },
      sciencePark: { minutes: 45, walkMin: 5, transfers: 1, routeZh: '巴士往鑽石山／彩虹轉東鐵線', routeEn: 'Bus to Diamond Hill / MTR East Rail' },
      airport: { minutes: 70, walkMin: 5, transfers: 1, routeZh: '機場巴士 A29P／E22P 轉乘', routeEn: 'Airport bus A29P / E22P' },
    },
  },
};

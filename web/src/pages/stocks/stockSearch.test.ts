import { expect, it } from 'vitest'
import { searchStocks } from './stockSearch.ts'

const stock = (name: string, code: string) => ({ id: code, name, code })
const STOCKS = [stock('KODEX 삼성그룹', '102780'), stock('삼성전자우', '005935'), stock('삼성전자', '005930'), stock('NAVER', '035420')]
const names = (query: string) => searchStocks(STOCKS, query).map((s) => s.name)

it('이름의 일부나 코드로 찾고 공백과 대소문자는 무시한다', () => {
  expect(names(' naver ')).toEqual(['NAVER'])
  expect(names('00593')).toEqual(['삼성전자우', '삼성전자'])
  expect(names('  ')).toEqual([])
})

it('이름과 코드의 경계에 걸친 말은 찾지 않는다', () => {
  expect(names('전자005930')).toEqual([])
  expect(names('전자 0')).toEqual([])
})

it('정확히 같은 것, 앞부분이 같은 것, 나머지 순서다', () => {
  expect(names('삼성전자')).toEqual(['삼성전자', '삼성전자우'])
  expect(names('삼성')).toEqual(['삼성전자우', '삼성전자', 'KODEX 삼성그룹'])
  expect(names('005930')).toEqual(['삼성전자'])
})

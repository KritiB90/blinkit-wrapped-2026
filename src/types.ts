export type OrderItem = {
  name: string
  qty: number
  price: number | null
}

export type RawBlinkitOrder = {
  id: string | null
  cart_id?: string | null
  date: string | null
  total: number | null
  currency?: string
  status: string | null
  payment?: string | null
  items: OrderItem[]
}

export type CategoryId =
  | 'dairy'
  | 'produce'
  | 'staples'
  | 'snacks'
  | 'beverages'
  | 'personal_care'
  | 'household'
  | 'home'
  | 'beauty'
  | 'meat'
  | 'bakery'
  | 'frozen'
  | 'baby'
  | 'pet'
  | 'health'
  | 'other'

export type CategorizedItem = OrderItem & {
  category: CategoryId
  allocated: number
}

export type AnalyzedOrder = {
  id: string
  date: string
  total: number
  status: string
  payment: string | null
  items: CategorizedItem[]
  included: boolean
}

export type CategoryBucket = {
  id: CategoryId
  label: string
  amount: number
  itemCount: number
  share: number
}

export type MonthBucket = {
  key: string
  label: string
  amount: number
  orders: number
}

export type TopItem = {
  name: string
  amount: number
  qty: number
  category: CategoryId
}

export type SpendReport = {
  year: number
  totalSpend: number
  orderCount: number
  cancelledCount: number
  avgOrderValue: number
  categories: CategoryBucket[]
  months: MonthBucket[]
  topItems: TopItem[]
  paymentMix: { method: string; amount: number; orders: number }[]
  orders: AnalyzedOrder[]
  isSample: boolean
}

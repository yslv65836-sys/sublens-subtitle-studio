import React from 'react';
import ReactDOM from 'react-dom/client';
import { ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import App from './App.jsx';
import './styles.css';

const themeConfig = {
  token: {
    colorPrimary: '#1D4ED8',
    colorInfo: '#1D4ED8',
    colorSuccess: '#15803D',
    colorWarning: '#B45309',
    colorError: '#B91C1C',
    colorTextBase: '#0F172A',
    colorTextSecondary: '#475569',
    colorBgContainer: '#FFFFFF',
    colorBgLayout: '#F8FAFC',
    colorBorder: '#CBD5E1',
    colorBorderSecondary: '#E2E8F0',
    borderRadius: 6,
    fontSize: 14,
    fontFamily:
      "'Inter', -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif"
  },
  components: {
    Table: {
      headerBg: '#F8FAFC',
      headerColor: '#334155',
      rowHoverBg: '#F8FAFC',
      borderColor: '#E2E8F0',
      cellPaddingBlock: 10,
      cellPaddingInline: 12
    },
    Segmented: {
      trackBg: '#F1F5F9',
      itemSelectedBg: '#FFFFFF',
      itemSelectedColor: '#0F172A',
      itemColor: '#475569'
    }
  }
};

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ConfigProvider locale={zhCN} theme={themeConfig}>
      <App />
    </ConfigProvider>
  </React.StrictMode>
);

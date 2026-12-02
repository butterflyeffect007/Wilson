import { useEffect, useState } from 'react';

export const useLiveData = () => {
  const [data, setData] = useState<any>(null);
  
  useEffect(() => {
    const fetchData = async () => {
      try {
        const response = await fetch('https://api.example.com/live-data');
        const result = await response.json();
        setData(result);
      } catch (error) {
        console.error('Live data fetch failed:', error);
      }
    };
    
    fetchData();
    const interval = setInterval(fetchData, 300000);
    return () => clearInterval(interval);
  }, []);
  
  return data;
};

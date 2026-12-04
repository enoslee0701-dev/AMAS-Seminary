import React from 'react';
import { usePT } from '../ptContext';
import PageHeader, { PageHeaderSpacer } from '../../ui/PageHeader';

const Header: React.FC<{ title: string; onBackLocal?: () => void }> = ({ title, onBackLocal }) => {
  const { onBack } = usePT();
  return (
    <>
      <PageHeader title={title} onBack={onBackLocal || onBack} />
      <PageHeaderSpacer />
    </>
  );
};

export default Header;

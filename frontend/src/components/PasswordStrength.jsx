import React from 'react';
import { passwordStrength } from '../utils/passwordPolicy';

// The meter behind the recovery wizard and the register wizard. One component
// keeps both pages from disagreeing about what "Strong" looks like, and stops
// either from claiming a password is acceptable while the other says it is not.
const PasswordStrength = ({ value, className = '' }) => {
  const strength = passwordStrength(value);

  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <div className="xp-track flex-1">
        <div
          className="xp-fill"
          style={{
            width: `${strength.percent}%`,
            background: strength.color
          }}
        />
      </div>

      <span
        className="whitespace-nowrap text-xs font-bold"
        style={{ color: strength.color }}
      >
        {strength.label}
      </span>
    </div>
  );
};

export default PasswordStrength;

/* eslint-disable */
import axios from 'axios';
import { showAlert } from './alert';

// Message from the API, or a generic one when there is no response (network error)
export const errorMessage = err =>
  (err.response && err.response.data && err.response.data.message) ||
  'Something went wrong. Please try again!';

export const login = async (email, password) => {
  try {
    const res = await axios({
      method: 'POST',
      url: '/api/v1/users/login',
      data: {
        email,
        password
      }
    });
    if (res.data.status === 'success') {
      showAlert('success', 'Logged in successfully!');
      window.setTimeout(() => {
        location.assign('/');
      }, 1500);
    }
  } catch (err) {
    showAlert('error', errorMessage(err));
  }
};

export const signup = async (name, email, password, passwordConfirm) => {
  try {
    const res = await axios({
      method: 'POST',
      url: '/api/v1/users/signup',
      data: { name, email, password, passwordConfirm }
    });
    if (res.data.status === 'success') {
      showAlert('success', 'Account created! Welcome to Natours.');
      window.setTimeout(() => {
        location.assign('/');
      }, 1500);
    }
  } catch (err) {
    showAlert('error', errorMessage(err));
  }
};

export const logout = async () => {
  try {
    const res = await axios({
      method: 'POST',
      url: '/api/v1/users/logout'
    });
    if (res.data.status === 'success') location.reload();
  } catch (err) {
    showAlert('error', 'Error logging out. Please try again!');
  }
};

export const resetPassword = async (token, password, passwordConfirm) => {
  try {
    const res = await axios({
      method: 'PATCH',
      url: `/api/v1/users/resetPassword/${encodeURIComponent(token)}`,
      data: { password, passwordConfirm }
    });
    if (res.data.status === 'success') {
      showAlert('success', 'Password changed! You are now logged in.');
      window.setTimeout(() => {
        location.assign('/');
      }, 1500);
    }
  } catch (err) {
    showAlert('error', errorMessage(err));
  }
};

// export type UserStatus =
//   | 'Active'
//   | 'Inactive'
//   | string;
// export type Users = {
//   id: string;
//   full_name: string;
//   email: string;
//   address: string;
//   country: string;
//   status: UserStatus;
//   role: string;
//   type_user: string;
//   issue_date: string;
//   description: string;
//   client_email: string;
//   client_address: string;
//   client_country: string;
//   client_name: string;
//   client_company: string;
// };
export type UserStatus =
  | 'Active'
  | 'Inactive'
  | string;
export type Users = {
  id: string;
  full_name: string;
  email: string;
  address: string;
  country: string;
  status: UserStatus;
  role: string;
  issue_date: string;
  description: string;
  client_email: string;
  client_address: string;
  client_country: string;
  client_name: string;
  client_company: string;
};
